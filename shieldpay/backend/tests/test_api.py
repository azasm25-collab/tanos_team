from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest

from shieldpay.api import create_app
from shieldpay.config import Settings
from shieldpay.models import Invoice, now
from shieldpay.wallet import Note, payment_uri


@pytest.fixture
def fixture(tmp_path, monkeypatch):
    settings = Settings(f"sqlite:///{(tmp_path / 'project.db').as_posix()}", "test-secret-that-is-at-least-32-bytes",
                        "http://testserver")
    monkeypatch.setenv("DATABASE_URL", settings.database)
    monkeypatch.setenv("SHIELDPAY_SECRET", settings.secret)
    command.upgrade(Config("alembic.ini"), "head")
    app = create_app(settings)
    with TestClient(app) as client:
        yield app, client


def demo(client):
    assert client.post("/api/auth/demo").status_code == 200


def invoice(client, headers=None, **updates):
    return client.post("/api/invoices", json={"title": "Studio work", "amount": "2.5", **updates}, headers=headers)


def transition(client, public_id, event, stage, outcome="exact"):
    return client.post(f"/api/checkout/{public_id}/simulate", json={"key": event, "stage": stage, "outcome": outcome})


def test_checkout_two_clients_and_receipt(fixture):
    app, owner = fixture
    demo(owner)
    key = {"Idempotency-Key": uuid4().hex}
    record = invoice(owner, key, description="Owner-only note").json()
    assert invoice(owner, key, description="Owner-only note").json()["id"] == record["id"]
    assert invoice(owner, key, title="Other invoice").status_code == 409
    with app.state.sessions() as session:
        assert session.get(Invoice, record["id"]).description.startswith("enc:v1:")
        assert session.get(Invoice, record["id"]).description != "Owner-only note"
    assert owner.get(f"/api/invoices/{record['id']}").json()["description"] == "Owner-only note"
    link = f"/api/checkout/{record['public_id']}"
    with TestClient(app) as payer:
        public = payer.get(link).json()
        assert public["status"] == "Pending"
        assert public["uri"] is None
        assert "description" not in public and "id" not in public
        assert payer.get(f"/api/invoices/{record['id']}").status_code == 401
        demo(payer)
        assert payer.get(f"/api/invoices/{record['id']}").status_code == 404
        event = uuid4().hex
        assert transition(payer, record["public_id"], event, "observe").json()["status"] == "Confirming"
        assert transition(payer, record["public_id"], event, "observe").json()["pending"] == "2.5"
        assert transition(payer, record["public_id"], event, "confirm").json()["status"] == "Paid"
        assert transition(payer, record["public_id"], event, "confirm").json()["received"] == "2.5"
    rows = owner.get("/api/workspace").json()["transactions"]
    assert sum(row["title"] == "Studio work" for row in rows) == 1
    receipt = owner.get(f"/api/invoices/{record['id']}/receipt")
    assert receipt.status_code == 200 and receipt.content.startswith(b"%PDF")


def test_partial_top_up_overpayment_and_expiration(fixture):
    app, client = fixture
    demo(client)
    record = invoice(client).json()
    link = record["public_id"]
    event = uuid4().hex
    assert transition(client, link, event, "observe", "partial").json()["pending"] == "1.25"
    assert transition(client, link, event, "confirm").json()["status"] == "Underpaid"
    event = uuid4().hex
    assert transition(client, link, event, "observe", "over").json()["pending"] == "1.375"
    result = transition(client, link, event, "confirm").json()
    assert result["status"] == "Overpaid" and result["received"] == "2.625"
    expired = invoice(client).json()
    with app.state.sessions() as session:
        session.get(Invoice, expired["id"]).expires = now() - 2
        session.commit()
    assert client.get(f"/api/checkout/{expired['public_id']}").json()["status"] == "Expired"
    assert transition(client, expired["public_id"], uuid4().hex, "observe").status_code == 409


def test_concurrent_simulation_is_credited_once(fixture):
    app, client = fixture
    demo(client)
    record = invoice(client).json()
    def send(_):
        with TestClient(app) as payer:
            return transition(payer, record["public_id"], uuid4().hex, "observe").status_code
    with ThreadPoolExecutor(max_workers=4) as pool:
        assert sorted(pool.map(send, range(4))) == [200, 409, 409, 409]


def test_privacy_scope_audit_and_revoke(fixture):
    app, client = fixture
    demo(client)
    output = client.post("/api/disclosures", json={"fields": ["received"]}).json()
    with TestClient(app) as public:
        report = public.get("/api/reports/" + output["token"])
        assert report.status_code == 200
        assert set(report.json()["values"]) == {"received"}
        assert public.post(f"/api/disclosures/{output['id']}/revoke").status_code == 401
    assert len(client.get(f"/api/disclosures/{output['id']}/access").json()) == 1
    assert client.post(f"/api/disclosures/{output['id']}/revoke").status_code == 204
    assert client.get("/api/reports/" + output["token"]).status_code == 404


def test_signup_origin_and_sandbox_boundaries(fixture):
    _, client = fixture
    credentials = {"email": "owner@example.com", "password": "test-password-long"}
    assert client.post("/api/auth/register", json=credentials, headers={"Origin": "https://other.example"}).status_code == 403
    response = client.post("/api/auth/register", json=credentials)
    assert response.status_code == 201 and "HttpOnly" in response.headers["set-cookie"]
    assert invoice(client, mode="testnet").status_code == 422
    assert invoice(client, mode="testnet", address="utest1examplefortest").status_code == 503
    assert client.get("/api/workspace?mode=testnet").json()["invoices"] == []
    key = client.post("/api/keys", json={"name": "integration"}).json()["key"]
    header = {"Authorization": f"Bearer {key}", "Idempotency-Key": uuid4().hex}
    result = client.post("/api/sandbox/invoices", json={"title": "Shop invoice", "amount": "1.25"}, headers=header)
    assert result.status_code == 201
    assert client.post("/api/sandbox/invoices", json={"title": "Shop invoice", "amount": "1.25", "mode": "testnet"}, headers=header).status_code == 403
    item = client.get("/api/keys").json()[0]
    assert item["uses"] == 2 and "key" not in item
    assert client.post(f"/api/keys/{item['id']}/revoke").status_code == 204
    assert client.post("/api/sandbox/invoices", json={"title": "Shop invoice", "amount": "1.25"}, headers=header).status_code == 401
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401
    assert client.post("/api/auth/login", json=credentials).status_code == 200


def test_merchant_batch_and_exact_precision(fixture):
    _, client = fixture
    demo(client)
    assert invoice(client, amount="0.000000001").status_code == 422
    assert invoice(client, amount="0.00000001").json()["amount"] == "0.00000001"
    store = client.post("/api/stores", json={"name": "Studio"}).json()
    assert client.post(f"/api/stores/{store['id']}/products", json={"name": "Print", "amount": "2"}).status_code == 201
    assert invoice(client, store_id=store["id"]).status_code == 201
    assert client.post("/api/invoices/batch", json=[{"title": "Batch 1", "amount": "2"}, {"title": "Batch 2", "amount": "invalid"}]).status_code == 422
    assert not any(item["title"].startswith("Batch") for item in client.get("/api/workspace").json()["invoices"])
    assert client.post("/api/invoices/batch", json=[{"title": "Batch 1", "amount": "2"}]).status_code == 201


def test_demo_outgoing_retry_and_balance(fixture):
    _, client = fixture
    demo(client)
    key = {"Idempotency-Key": uuid4().hex}
    data = {"reference": "Design renewal", "amount": "2.5"}
    response = client.post("/api/wallet/demo-send", json=data, headers=key)
    assert response.status_code == 201
    assert client.post("/api/wallet/demo-send", json=data, headers=key).json() == response.json()
    assert client.post("/api/wallet/demo-send", json={**data, "amount": "2"}, headers=key).status_code == 409
    assert client.post("/api/wallet/demo-send", json={**data, "amount": "1000"},
                       headers={"Idempotency-Key": uuid4().hex}).status_code == 409
    assert sum(row["title"] == data["reference"] for row in client.get("/api/workspace").json()["transactions"]) == 1


def test_testnet_reconciliation_records_real_fields_only_and_reverts(fixture):
    app, _ = fixture
    class WalletFixture:
        configured = True
        notes = []
        async def resolve(self, address, **_):
            return address, "shielded", [address]
        async def scan(self, *_):
            return self.notes
        async def check_network(self):
            return None

    wallet = WalletFixture()
    api = create_app(app.state.settings, wallet=wallet)
    with TestClient(api) as client:
        assert client.post("/api/auth/register", json={"email": "wallet@example.com", "password": "password-long"}).status_code == 201
        address = "utest1fixture"
        record = invoice(client, mode="testnet", address=address).json()
        assert record["uri"] == payment_uri(address, 250_000_000)
        assert invoice(client, mode="testnet", address=address).status_code == 409
        refresh = f"/api/checkout/{record['public_id']}/refresh"
        assert transition(client, record["public_id"], uuid4().hex, "observe").status_code == 409
        txid = "a" * 64
        wallet.notes = [Note("sapling:" + txid + ":0", txid, 250_000_000, 1)]
        assert client.post(refresh).json()["status"] == "Confirming"
        wallet.notes = [Note("sapling:" + txid + ":0", txid, 250_000_000, 2)]
        assert client.post(refresh).json()["status"] == "Paid"
        assert client.post(refresh).json()["received"] == "2.5"
        ledger = client.get("/api/workspace?mode=testnet").json()["transactions"]
        assert len(ledger) == 1 and ledger[0]["txid"] == txid
        wallet.notes = []
        assert client.post(refresh).json()["status"] == "Pending"
        assert not client.get("/api/workspace?mode=testnet").json()["transactions"]
