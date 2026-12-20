"""Start the local ShieldPay API against the configured Supabase project."""
import argparse
import os
import secrets
import socket
import warnings
from getpass import GetPassWarning, getpass
from pathlib import Path

import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import URL
from shieldpay.config import Settings, database

ROOT = Path(__file__).resolve().parent
HOST = "aws-0-eu-west-1.pooler.supabase.com"


def database_url(password):
    if not password or password == "[YOUR-DATABASE-PASSWORD]":
        raise SystemExit("Введите пароль базы данных Supabase.")
    return URL.create(
        "postgresql+psycopg", username="postgres.gibpphgrtvytykjnksdu", password=password,
        host=HOST, port=5432, database="postgres",
        query={"sslmode": "require", "connect_timeout": "10"},
    )


def app_secret():
    if os.getenv("SHIELDPAY_SECRET"):
        return os.environ["SHIELDPAY_SECRET"]
    path = ROOT.parent / ".data" / "supabase.secret"
    path.parent.mkdir(exist_ok=True)
    if not path.exists():
        with path.open("x", encoding="ascii") as file:
            file.write(secrets.token_urlsafe(48))
    return path.read_text(encoding="ascii").strip()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--migrate-only", action="store_true")
    parser.add_argument("--port", type=int, default=8001)
    args = parser.parse_args()
    if not args.migrate_only:
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", args.port)) == 0:
                raise SystemExit(f"Порт {args.port} уже занят. Проверьте http://127.0.0.1:{args.port}/api/docs")
    password = os.environ.pop("SUPABASE_DB_PASSWORD", "")
    env_file = ROOT / ".env"
    if not password and env_file.exists():
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            if line.startswith("SUPABASE_DB_PASSWORD="):
                password = line.partition("=")[2]
                break
    if not password:
        warnings.simplefilter("error", GetPassWarning)
        try:
            password = getpass("Пароль БД Supabase: ")
        except GetPassWarning:
            raise SystemExit("Для скрытого ввода запустите скрипт в терминале.")
    url = database_url(password)
    os.environ["DATABASE_URL"] = url.render_as_string(hide_password=False)
    os.environ["SHIELDPAY_SECRET"] = app_secret()
    os.environ["SHIELDPAY_DB_SCHEMA"] = "shieldpay"
    engine = database(Settings.load()).kw["bind"]
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS shieldpay")
        conn.exec_driver_sql("REVOKE ALL ON SCHEMA shieldpay FROM PUBLIC, anon, authenticated")
        if conn.exec_driver_sql("SELECT current_schema()").scalar_one() != "shieldpay":
            raise SystemExit("Схема shieldpay недоступна.")
    command.upgrade(Config(str(ROOT / "alembic.ini")), "head")
    with engine.connect() as conn:
        revision = conn.exec_driver_sql("SELECT version_num FROM shieldpay.alembic_version").scalar_one()
        print(f"ShieldPay schema revision: {revision}")
    engine.dispose()
    if args.migrate_only:
        return
    uvicorn.run("shieldpay.main:app", host="127.0.0.1", port=args.port,
                headers=[("X-ShieldPay-Backend", "supabase")], access_log=False)


if __name__ == "__main__":
    main()
