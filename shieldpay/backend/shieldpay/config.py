from dataclasses import dataclass
from functools import cached_property
import os
from pathlib import Path
from base64 import urlsafe_b64encode

from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker


@dataclass(frozen=True)
class Settings:
    database: str
    secret: str
    origin: str
    secure_cookie: bool = False
    rpc_url: str = ""
    rpc_user: str = ""
    rpc_password: str = ""
    confirmations: int = 2
    zebra_url: str = ""
    wallet_account: str = ""
    testnet_email: str = ""
    poll_seconds: int = 0

    @cached_property
    def data_cipher(self):
        key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"shieldpay-db-v1").derive(self.secret.encode())
        return Fernet(urlsafe_b64encode(key))

    def seal(self, value):
        return "enc:v1:" + self.data_cipher.encrypt(value.encode()).decode() if value else ""

    def unseal(self, value):
        if value.startswith("enc:v1:"):
            return self.data_cipher.decrypt(value[7:].encode()).decode()
        return value

    @classmethod
    def load(cls):
        secret = os.getenv("SHIELDPAY_SECRET", "")
        if len(secret.encode()) < 32:
            raise RuntimeError("Set SHIELDPAY_SECRET to at least 32 bytes.")
        default_db = Path(__file__).resolve().parents[1] / "shieldpay-local.db"
        origin = os.getenv("APP_ORIGIN", "").strip().rstrip("/")
        if os.getenv("VERCEL") == "1":
            if not os.getenv("DATABASE_URL", "").startswith("postgresql+psycopg://"):
                raise RuntimeError("Set DATABASE_URL with the postgresql+psycopg:// driver.")
            if not origin:
                host = os.getenv("VERCEL_URL")
                if os.getenv("VERCEL_ENV") == "production":
                    host = os.getenv("VERCEL_PROJECT_PRODUCTION_URL") or host
                if not host:
                    raise RuntimeError("Enable Vercel system environment variables or set APP_ORIGIN.")
                origin = f"https://{host}"
        return cls(
            os.getenv("DATABASE_URL", f"sqlite:///{default_db.as_posix()}"),
            secret,
            origin or "http://localhost:3000",
            os.getenv("SECURE_COOKIE") == "1",
            os.getenv("ZCASH_RPC_URL", ""),
            os.getenv("ZCASH_RPC_USER", ""),
            os.getenv("ZCASH_RPC_PASSWORD", ""),
            max(1, int(os.getenv("ZCASH_CONFIRMATIONS", "2"))),
            os.getenv("ZEBRA_RPC_URL", ""),
            os.getenv("ZALLET_ACCOUNT_UUID", ""),
            os.getenv("SHIELDPAY_TESTNET_EMAIL", "").lower(),
            max(0, int(os.getenv("ZCASH_POLL_SECONDS", "0"))),
        )


def database(settings):
    engine = create_engine(settings.database, pool_pre_ping=True)
    default_schema = "shieldpay" if os.getenv("VERCEL") == "1" else ""
    if engine.dialect.name == "postgresql" and os.getenv("SHIELDPAY_DB_SCHEMA", default_schema) == "shieldpay":
        # Supabase's session pooler ignores search_path in startup options.
        @event.listens_for(engine, "connect", insert=True)
        def set_schema(connection, _):
            with connection.cursor() as cursor:
                cursor.execute("SET search_path TO shieldpay")
            connection.commit()

    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def configure(connection, _):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

    return sessionmaker(engine, expire_on_commit=False)
