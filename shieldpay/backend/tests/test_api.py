from concurrent.futures import ThreadPoolExecutor
import asyncio
import hmac
from io import BytesIO
from uuid import uuid4
from zipfile import ZipFile

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import httpx
import pytest

from shieldpay.api import create_app
from shieldpay.config import Settings
from shieldpay.models import Invoice, Template, now
from shieldpay.scheduling import generate_due
from shieldpay.security import totp
from shieldpay.wallet import Note, payment_uri
from shieldpay.webhooks import send_due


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


def test_lightwallet_requires_member(fixture, monkeypatch):
    from shieldpay import lightwallet

    _, client = fixture
    path = "/api/wallet/testnet/coins"
    body = {"address": "tm" + "A" * 33}
    monkeypatch.setattr(lightwallet, "coins", lambda address: {"coins": [], "height": 42})
    assert client.post(path, json=body).status_code == 401
    demo(client)
    assert client.post(path, json=body).status_code == 403
    assert client.post("/api/wallet/testnet/broadcast", json={"raw": "050000800a27a726" + "00"*150}).status_code == 403
    assert client.post("/api/auth/register", json={"email":"wallet@example.org", "password":"long-wallet-password"}).status_code == 201
    assert client.post(path, json=body).json()["height"] == 42
    assert client.post(path, json={"address":"t1" + "A"*33}).status_code == 422


def invoice(client, headers=None, **updates):
    return client.post("/api/invoices", json={"title": "Studio work", "amount": "2.5", **updates}, headers=headers)


def transition(client, public_id, event, stage, outcome="exact"):
    return client.post(f"/api/checkout/{public_id}/simulate", json={"key": event, "stage": stage, "outcome": outcome})


def test_periods_and_exports(fixture):
    _, client = fixture
    demo(client)
    assert len(client.get("/api/workspace?days=1").json()["summary"]["chart"]) == 24
    assert len(client.get("/api/workspace?days=365").json()["summary"]["chart"]) == 365
    assert client.get("/api/workspace?start=2026-01-01").status_code == 422
    history = client.get("/api/workspace?start=2024-02-28&end=2024-03-01").json()["summary"]
    assert [point["date"] for point in history["chart"]] == ["2024-02-28", "2024-02-29", "2024-03-01"]
    assert history["comparison"]["received"] is None
    assert client.get("/api/export.pdf?days=1").content.startswith(b"%PDF")
    with ZipFile(BytesIO(client.get("/api/export.xlsx").content)) as book:
        assert b"Design retainer" in book.read("xl/worksheets/sheet1.xml")


def test_upgrade_preserves_initial_schema_data(tmp_path, monkeypatch):
    settings = Settings(f"sqlite:///{(tmp_path / 'upgrade.db').as_posix()}", "test-secret-that-is-at-least-32-bytes",
                        "http://testserver")
    monkeypatch.setenv("DATABASE_URL", settings.database)
    monkeypatch.setenv("SHIELDPAY_SECRET", settings.secret)
    config = Config("alembic.ini")
    command.upgrade(config, "0001")
    import sqlite3
    with sqlite3.connect(tmp_path / "upgrade.db") as connection:
        owner, record, token = uuid4().hex, uuid4().hex, uuid4().hex + uuid4().hex
        connection.execute("INSERT INTO users(id,role,created) VALUES(?,?,?)", (owner, "demo", now()))
        connection.execute("""INSERT INTO invoices
            (id,owner,public_id,mode,title,recipient,description,amount,created,expires,last_scan)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                           (record, owner, token, "demo", "Legacy test invoice", "Customer", settings.seal("Private"),
                            250000000, now(), now() + 3600, 0))
    command.upgrade(config, "head")
    app = create_app(settings)
    with TestClient(app) as client:
        invoice_view = client.get(f"/api/checkout/{token}").json()
        assert invoice_view["title"] == "Legacy test invoice"
        assert invoice_view["amount"] == "2.5" and invoice_view["status"] == "Pending"
    with app.state.sessions() as session:
        assert settings.unseal(session.get(Invoice, record).description) == "Private"


def test_view_limit_is_atomic_and_preview_does_not_publish(fixture):
    app, client = fixture
    demo(client)
    data = {"fields": ["received"], "max_views": 1}
    assert set(client.post("/api/disclosures/preview", json=data).json()["values"]) == {"received"}
    assert client.get("/api/disclosures").json() == []
    report = client.post("/api/disclosures", json=data).json()
    assert client.get("/api/privacy/score").json()["score"] == 80

    def open_report(_):
        with TestClient(app) as recipient:
            return recipient.get(f"/api/reports/{report['token']}").status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(open_report, range(2))) == [200, 404]
    assert len(client.get(f"/api/disclosures/{report['id']}/access").json()) == 1
    assert client.get("/api/privacy/score").json()["score"] == 100


def test_quote_cancellation_and_idempotency(fixture, monkeypatch):
    app, client = fixture
    demo(client)
    quote = client.post("/api/rates/quote", json={"mode": "demo", "amount": "60000", "currency": "KZT"}).json()
    assert quote["zec"] == "2.5" and quote["source"] == "ShieldPay Demo"
    with TestClient(app) as other:
        demo(other)
        assert invoice(other, quote_token=quote["quote_token"]).status_code == 422
    assert invoice(client, quote_token=quote["quote_token"], amount="3").status_code == 422
    key = {"Idempotency-Key": uuid4().hex}
    record = invoice(client, key, quote_token=quote["quote_token"]).json()
    monkeypatch.setattr("shieldpay.exchange.now", lambda: quote["quote_expires"])
    assert invoice(client, key, quote_token=quote["quote_token"]).json()["id"] == record["id"]
    assert invoice(client, quote_token=quote["quote_token"]).status_code == 422
    route = f"/api/invoices/{record['id']}/cancel"
    assert client.post(route).json()["status"] == "Cancelled"
    assert client.post(route).status_code == 200
    assert transition(client, record["public_id"], uuid4().hex, "observe").status_code == 409


def test_public_cart_uses_store_prices_and_does_not_accept_cross_store_items(fixture):
    app, owner = fixture
    demo(owner)
    store = owner.post("/api/stores", json={"name": "Café"}).json()["id"]
    second = owner.post("/api/stores", json={"name": "Secondary"}).json()["id"]
    product = owner.post(f"/api/stores/{store}/products", json={"name": "Coffee", "amount": "0.21", "category": "Drinks"}).json()
    other = owner.post(f"/api/stores/{second}/products", json={"name": "Other", "amount": "10"}).json()
    base = f"/api/storefront/{store}"
    with TestClient(app) as public:
        assert public.get(base).status_code == 404
        assert owner.patch(f"/api/stores/{store}/publication", json={"published": True}).status_code == 200
        assert public.get(base).json()["products"] == [{**product, "image": None, "available": None}]
        key = {"Idempotency-Key": uuid4().hex}
        assert public.post(f"{base}/orders", headers=key, json={"lines": [{"product_id": other["id"], "quantity": 1}]}).status_code == 422
        cart = {"lines": [{"product_id": product["id"], "quantity": 3}]}
        result = public.post(f"{base}/orders", headers=key, json=cart).json()
        assert public.post(f"{base}/orders", headers=key, json=cart).json() == result
        details = public.get(f"/api/checkout/{result['public_id']}").json()
        assert details["amount"] == "0.63" and details["mode"] == "demo"
        assert details["order_items"][0]["quantity"] == 3


def test_store_inventory_reservations_and_promotion(fixture):
    app, owner = fixture
    demo(owner)
    store = owner.post("/api/stores", json={"name": "Prints"}).json()["id"]
    product = owner.post(f"/api/stores/{store}/products", json={"name": "Limited print", "amount": "4", "stock": 1}).json()
    assert owner.patch(f"/api/stores/{store}/publication", json={"published": True}).status_code == 200
    assert owner.put(f"/api/stores/{store}/promotions", json={"code": "start25", "percent": 25}).json()["code"] == "START25"
    base = f"/api/storefront/{store}"
    payload = {"lines": [{"product_id": product["id"], "quantity": 1}], "promotion": "start25"}

    def order(_):
        with TestClient(app) as buyer:
            return buyer.post(f"{base}/orders", json=payload, headers={"Idempotency-Key": uuid4().hex})

    with ThreadPoolExecutor(max_workers=2) as pool:
        attempts = sorted(pool.map(order, range(2)), key=lambda response: response.status_code)
    assert [result.status_code for result in attempts] == [201, 409]
    token = attempts[0].json()["public_id"]
    assert owner.get(f"/api/checkout/{token}").json()["amount"] == "3"
    assert owner.get(base).json()["products"][0]["available"] == 0
    record = next(item for item in owner.get("/api/workspace").json()["invoices"] if item["public_id"] == token)
    assert owner.post(f"/api/invoices/{record['id']}/cancel").status_code == 200
    assert owner.get(base).json()["products"][0]["available"] == 1


def test_schedule_retries_and_pos_history(fixture):
    app, client = fixture
    demo(client)
    entry = client.post("/api/templates", json={"name": "Subscription", "amount": "1", "days": 7, "automatic": True}).json()
    with app.state.sessions() as session:
        session.get(Template, entry["id"]).next_due = now() - 1
        session.commit()
    with ThreadPoolExecutor(max_workers=3) as executor:
        list(executor.map(generate_due, [app.state.sessions] * 3))
    assert len(client.get("/api/schedule-runs").json()) == 1
    sale = client.post("/api/pos/invoices", json={"title": "Sale", "amount": "1"},
                       headers={"Idempotency-Key": uuid4().hex}).json()
    assert sale["pos"] and sale["mode"] == "demo"


def test_totp_replay_recovery_and_revocation(fixture, monkeypatch):
    app, client = fixture
    timestamp = now()
    monkeypatch.setattr("shieldpay.security.now", lambda: timestamp)
    credentials = {"email": "security@example.org", "password": "a-long-test-password"}
    assert client.post("/api/auth/register", json=credentials).status_code == 201
    with TestClient(app) as secondary:
        assert secondary.post("/api/auth/login", json=credentials).status_code == 200
        setup = client.post("/api/auth/totp/setup", json={"password": credentials["password"]}).json()
        code = totp(setup["secret"], timestamp // 30)
        enabled = client.post("/api/auth/totp/confirm", json={"setup": setup["setup"], "code": code})
        assert enabled.status_code == 200
        recovery = enabled.json()["recovery_codes"][0]
        assert secondary.get("/api/auth/me").status_code == 401
        assert secondary.post("/api/auth/login", json=credentials).status_code == 401
        assert secondary.post("/api/auth/login", json={**credentials, "code": code}).status_code == 401
        assert secondary.post("/api/auth/login", json={**credentials, "code": recovery}).status_code == 200
        assert secondary.post("/api/auth/login", json={**credentials, "code": recovery}).status_code == 401
        assert client.post("/api/security/sessions/revoke-others").status_code == 204
        assert secondary.get("/api/auth/me").status_code == 401


def test_notifications_and_assistant_are_owner_scoped(fixture):
    app, client = fixture
    demo(client)
    record = invoice(client, title="Notification invoice").json()
    for stage in ("observe", "confirm"):
        assert transition(client, record["public_id"], "notification-demo-key", stage, "partial").status_code == 200
    notices = [item for item in client.get("/api/notifications").json() if item["title"] == "Notification invoice"]
    assert {item["status"] for item in notices} == {"Confirming", "Underpaid"}
    assert all(not item["read"] for item in notices)
    assert client.post("/api/notifications/read", json={"mode": "demo"}).status_code == 204
    assert all(item["read"] for item in client.get("/api/notifications").json())
    assert client.get("/api/notifications?mode=testnet").status_code == 403
    with TestClient(app) as other:
        demo(other)
        assert all(item["title"] != "Notification invoice" for item in other.get("/api/notifications").json())
        assert other.get(f"/api/invoices/{record['id']}/history").status_code == 404
    result = client.post("/api/assistant", json={"question": "Создай счёт на 50 000 тенге"}).json()
    assert result["draft"] == {"amount": "50000", "currency": "KZT"}
    assert not any(row["amount"] == "50000" for row in client.get("/api/workspace").json()["invoices"])


def test_market_rates_cache_and_reject_stale_quotes(fixture, monkeypatch):
    _, client = fixture
    timestamp = now()
    clock = [timestamp]
    attempts = []

    async def fetch(_):
        attempts.append(True)
        return {"rates": {"USD": "100", "EUR": "91", "ZEC": "1", "KZT": "50000"},
                "updated": timestamp, "source": "CoinGecko + Frankfurter"}

    monkeypatch.setattr("shieldpay.exchange.Exchange.fetch", fetch)
    monkeypatch.setattr("shieldpay.exchange.now", lambda: clock[0])
    assert client.post("/api/auth/register", json={"email": "market@example.org", "password": "long-market-password"}).status_code == 201
    assert client.get("/api/rates?mode=testnet").json()["status"] == "live"
    payload = {"mode": "testnet", "currency": "USD", "amount": "90"}
    assert client.post("/api/rates/quote", json=payload).json()["zec"] == "0.9"
    assert len(attempts) == 1
    clock[0] += 301
    assert client.get("/api/rates?mode=testnet").json()["status"] == "stale"
    assert client.post("/api/rates/quote", json=payload).status_code == 503


def test_webhook_signing_retry_and_allowlist(fixture, monkeypatch):
    app, client = fixture
    url = "https://payments.example.org/hooks"
    assert client.post("/api/auth/register", json={"email": "hooks@example.org", "password": "long-market-password"}).status_code == 201
    assert client.post("/api/webhooks", json={"url": url}).status_code == 422
    monetary_clock = [now()]
    monkeypatch.setattr("shieldpay.webhooks.now", lambda: monetary_clock[0])
    monkeypatch.setenv("SHIELDPAY_WEBHOOK_ALLOWLIST", url)
    secret = client.post("/api/webhooks", json={"url": url}).json()["secret"]
    record = invoice(client).json()
    public_id = record["public_id"]
    assert transition(client, public_id, "webhook-demo-key", "observe").status_code == 200
    monetary_clock[0] = now()
    statuses = [503, 200]

    def receive(request):
        expected = hmac.digest(secret.encode(), request.headers["ShieldPay-Timestamp"].encode() + b"." + request.content, "sha256").hex()
        assert request.headers["ShieldPay-Signature"] == f"v1={expected}"
        assert request.headers["ShieldPay-Event"]
        assert record["public_id"].encode() not in request.content
        return httpx.Response(statuses.pop(0))

    async def deliver():
        async with httpx.AsyncClient(transport=httpx.MockTransport(receive)) as http:
            await send_due(app.state.sessions, app.state.settings, http)

    asyncio.run(deliver())
    failed = client.get("/api/webhook-deliveries").json()[0]
    assert failed["attempts"] == 1 and failed["last_status"] == 503 and not failed["delivered"]
    monetary_clock[0] += 31
    asyncio.run(deliver())
    delivered = client.get("/api/webhook-deliveries").json()[0]
    assert delivered["attempts"] == 2 and delivered["delivered"]


def test_password_reset_is_single_use_and_ends_other_sessions(fixture, monkeypatch):
    app, client = fixture
    sent = []
    monkeypatch.setattr("shieldpay.recovery.recovery_enabled", lambda origin: True)
    monkeypatch.setattr("shieldpay.recovery.send_message", lambda *args: sent.append(args))
    credentials = {"email": "reset@example.org", "password": "initial-password"}
    assert client.post("/api/auth/register", json=credentials).status_code == 201
    with TestClient(app) as outsider:
        request = "/api/auth/recovery/request"
        assert outsider.post(request, json={"email": "missing@example.org"}).json() == {"accepted": True}
        assert sent == []
        assert outsider.post(request, json={"email": credentials["email"]}).json() == {"accepted": True}
        assert outsider.post(request, json={"email": credentials["email"]}).status_code == 202
        assert len(sent) == 1
        token = sent[0][2].split("/reset-password#")[1].splitlines()[0]
        payload = {"token": token, "password": "replacement-password"}
        assert outsider.post("/api/auth/recovery/complete", json=payload).status_code == 204
        assert outsider.post("/api/auth/recovery/complete", json=payload).status_code == 422
        assert client.get("/api/auth/me").status_code == 401
        assert outsider.post("/api/auth/login", json=credentials).status_code == 401
        assert outsider.post("/api/auth/login", json={**credentials, "password": payload["password"]}).status_code == 200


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


def test_workspace_memberships_enforce_roles_and_revocation(fixture):
    app, owner = fixture
    cashier, outsider = TestClient(app), TestClient(app)
    for client, email in ((owner, "owner@example.test"), (cashier, "cashier@example.test"),
                          (outsider, "other@example.test")):
        assert client.post("/api/auth/register", json={"email": email, "password": "password-test-123"}).status_code == 201
    owner_id = owner.get("/api/auth/me").json()["workspace"]["id"]
    ordinary = invoice(owner).json()
    outsider_invoice = invoice(outsider).json()
    assert cashier.put("/api/team/workspace", json={"id": owner_id}).status_code == 404
    invited = owner.post("/api/team/invites", json={"email": "cashier@example.test", "role": "cashier"}).json()
    assert outsider.post("/api/team/accept", json=invited).status_code == 404
    assert cashier.post("/api/team/accept", json=invited).status_code == 204
    assert cashier.post("/api/team/accept", json=invited).status_code == 404
    assert cashier.put("/api/team/workspace", json={"id": owner_id}).status_code == 204
    assert cashier.post("/api/team/invites", json={"email": "other@example.test", "role": "admin"}).status_code == 403
    assert invoice(cashier).status_code == 403
    assert cashier.get(f"/api/invoices/{ordinary['id']}").status_code == 404
    assert cashier.get(f"/api/invoices/{outsider_invoice['id']}/receipt").status_code == 404
    pos = cashier.post("/api/pos/invoices", json={"title": "Cashier sale", "amount": "2"},
                       headers={"Idempotency-Key": uuid4().hex})
    assert pos.status_code == 201
    assert [i["id"] for i in cashier.get("/api/workspace").json()["invoices"]] == [pos.json()["id"]]
    assert cashier.get("/api/export.csv").status_code == 403
    assert cashier.get("/api/disclosures").status_code == 403
    roster = owner.get("/api/team/members").json()["members"]
    member_id = next(item["id"] for item in roster if item["role"] == "cashier")
    membership = f"/api/team/members/{member_id}"
    assert owner.patch(membership, json={"role": "accountant"}).status_code == 204
    assert cashier.get("/api/export.csv").status_code == 200
    assert cashier.get(f"/api/invoices/{ordinary['id']}").status_code == 200
    assert cashier.post(f"/api/invoices/{ordinary['id']}/cancel").status_code == 403
    assert owner.patch(membership, json={"role": "admin"}).status_code == 204
    assert invoice(cashier).status_code == 201
    assert cashier.post("/api/team/invites", json={"email": "other@example.test", "role": "admin"}).status_code == 403
    assert cashier.patch(membership, json={"role": "accountant"}).status_code == 403
    assert cashier.get("/api/keys").status_code == 403
    assert owner.delete(membership).status_code == 204
    assert cashier.get("/api/workspace").status_code == 403
    assert cashier.get("/api/auth/me").json()["workspace"]["role"] == "owner"
    assert cashier.get("/api/workspace", headers={"X-ShieldPay-Workspace": owner_id}).status_code == 409
    assert cashier.get("/api/workspace").json()["invoices"] == []


def test_notification_channels_reminders_and_reports(fixture, monkeypatch):
    from shieldpay import notification_channels as channels
    app, client = fixture
    assert client.post("/api/auth/register", json={"email": "reports@example.test", "password": "password-test-123"}).status_code == 201
    assert client.get("/api/notification-settings").json()["email_configured"] is False
    assert client.put("/api/notification-settings", json={"email": True}).status_code == 503
    monkeypatch.setattr(channels, "recovery_enabled", lambda _: True)
    mocked = []
    monkeypatch.setattr(channels, "deliver_mail", lambda *args: mocked.append(args) or True)
    current = now()
    today = current // 86400 * 86400
    monkeypatch.setattr(channels, "now", lambda: today - 1)
    assert client.put("/api/notification-settings", json={"email": True, "report_hour": 0, "locale": "ru"}).status_code == 204
    monkeypatch.setattr(channels, "now", lambda: current)
    payment = invoice(client).json()
    assert transition(client, payment["public_id"], "testnotice000001", "observe", "partial").status_code == 200
    assert transition(client, payment["public_id"], "testnotice000001", "confirm", "partial").status_code == 200
    assert transition(client, payment["public_id"], "testnotice000002", "observe", "over").status_code == 200
    assert transition(client, payment["public_id"], "testnotice000002", "confirm", "over").status_code == 200
    expiring = invoice(client, title="Expiring today", hours=1).json()
    with app.state.sessions() as session:
        session.get(Invoice, expiring["id"]).expires = current + 1800
        session.commit()
    monkeypatch.setattr(channels, "now", now)
    channels.process_notifications(app.state.sessions, app.state.settings)
    channels.process_notifications(app.state.sessions, app.state.settings)
    assert sorted(subject.split(" · ")[-1] for _, subject, _ in mocked) == sorted([
        "Счёт оплачен частично", "Счёт оплачен с переплатой", "Срок счёта истекает в течение часа",
        "Ежедневный отчёт о поступлениях",
    ])
    assert all("Demo Mode" in subject and expiring["public_id"] not in text for _, subject, text in mocked)
    feed = client.get("/api/notifications").json()
    reminder = next(item for item in feed if item["status"] == "Expiring")
    assert client.post("/api/notifications/read", json={"id": reminder["id"]}).status_code == 204
    assert next(item for item in client.get("/api/notifications").json() if item["id"] == reminder["id"])["read"]
    assert all(item["status"] == "delivered" for item in client.get("/api/notification-settings").json()["deliveries"])


def test_browser_push_rejects_unapproved_hosts_and_cross_account_subscription(fixture, monkeypatch):
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    from base64 import urlsafe_b64encode
    from shieldpay import notification_channels as channels
    app, client = fixture
    second = TestClient(app)
    for viewer, email in ((client, "push@example.test"), (second, "otherpush@example.test")):
        assert viewer.post("/api/auth/register", json={"email": email, "password": "password-test-123"}).status_code == 201
    monkeypatch.setattr(channels, "push_config", lambda _: (None, "mailto:test@example.test", "public"))
    public = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    keys = {"p256dh": urlsafe_b64encode(public).decode().rstrip("="), "auth": "a" * 22}
    route = "/api/notification-settings/push"
    for endpoint in ("https://127.0.0.1/push", "https://fcm.googleapis.com@127.0.0.1/push",
                     "https://fcm.googleapis.com.evil.test/push", "http://fcm.googleapis.com/push"):
        assert client.post(route, json={"endpoint": endpoint, "keys": keys}).status_code == 422
    payload = {"endpoint": "https://fcm.googleapis.com/fcm/send/testing", "keys": keys}
    created = client.post(route, json=payload)
    assert created.status_code == 201
    assert second.post(route, json=payload).status_code == 409
    resource = f"{route}/{created.json()['id']}"
    assert second.delete(resource).status_code == 404
    assert client.delete(resource).status_code == 204


def test_schedule_pause_resume_and_template_reminder(fixture):
    app, client = fixture
    demo(client)
    created = client.post("/api/templates", json={"name": "Monthly due", "amount": "1", "days": 5, "remind": True})
    assert created.status_code == 201
    template_id = created.json()["id"]
    schedule = f"/api/templates/{template_id}/schedule"
    assert client.patch(schedule, json={"automatic": True}).json()["automatic"]
    assert not client.patch(schedule, json={"automatic": False}).json()["automatic"]
    with app.state.sessions() as session:
        record = session.get(Template, template_id)
        record.next_due = now() - 10
        session.commit()
    generate_due(app.state.sessions)
    assert any(item["status"] == "Reminder" and item["title"] == "Monthly due" for item in client.get("/api/notifications").json())
    assert client.patch(schedule, json={"automatic": True}).json()["automatic"]
    result = next(item for item in client.get("/api/templates").json() if item["id"] == template_id)
    assert result["next_due"] > now()
    assert not any(item["status"] == "Reminder" and item["title"] == "Monthly due" for item in client.get("/api/notifications").json())


def test_localized_validation_errors_and_assistant(fixture):
    _, client = fixture
    for language, expected in (("en", "Sign in to continue."), ("ru", "Войдите, чтобы продолжить."),
                               ("kk", "Жалғастыру үшін кіріңіз.")):
        response = client.get("/api/workspace", headers={"X-ShieldPay-Language": language})
        assert response.status_code == 401 and response.json()["detail"] == expected
    demo(client)
    headers = {"X-ShieldPay-Language": "kk"}
    invalid = client.post("/api/invoices", json={}, headers=headers)
    assert invalid.status_code == 422
    assert {"field": "Сома", "message": "Міндетті өрісті толтырыңыз."} in invalid.json()["detail"]
    answer = client.post("/api/assistant", json={"question": "Осы айда қанша табыс таптым?"}, headers=headers)
    assert answer.status_code == 200 and "Осы айда" in answer.json()["answer"]


def test_push_encryption_and_redirect_policy(fixture, monkeypatch):
    from base64 import urlsafe_b64encode
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
    import requests
    from shieldpay import notification_channels as channels

    app, _ = fixture
    settings = Settings(app.state.settings.database, app.state.settings.secret, "https://shieldpay.example.test")
    vapid = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value.to_bytes(32, "big")
    encode = lambda value: urlsafe_b64encode(value).decode().rstrip("=")
    monkeypatch.setenv("SHIELDPAY_VAPID_PRIVATE_KEY", encode(vapid))
    monkeypatch.setenv("SHIELDPAY_VAPID_SUBJECT", "mailto:ops@example.test")
    config = channels.push_config(settings)
    assert config is not None
    messages = []

    def post(client, url, **kwargs):
        messages.append(kwargs)
        response = requests.Response()
        response.status_code = 201 if len(messages) == 1 else 410
        response._content = b""
        return response

    monkeypatch.setattr(requests.Session, "post", post)
    receiver = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    subscription = {"endpoint": "https://fcm.googleapis.com/fcm/send/testing",
                    "keys": {"p256dh": encode(receiver), "auth": encode(b"0123456789abcdef")}}
    assert channels.send_push(config, subscription, "Payment received") == (True, False)
    assert messages[0]["allow_redirects"] is False
    assert messages[0]["headers"]["content-encoding"] == "aes128gcm"
    assert b"Payment received" not in messages[0]["data"]
    assert channels.send_push(config, subscription, "Payment received") == (False, True)


def test_testnet_store_allocates_a_verified_address_and_keeps_retry_idempotent(fixture, monkeypatch):
    from dataclasses import replace
    app, _ = fixture
    used_history = "utest1" + "a" * 25
    fresh = "utest1" + "b" * 25

    class WalletFixture:
        configured = True

        async def resolve(self, address, *, shielded_only):
            assert shielded_only
            return address, "shielded", [address]

        async def scan(self, receivers):
            return [Note("prior", "a" * 64, 100_000_000, 2)] if used_history in receivers else []

    settings = replace(app.state.settings, testnet_email="operator@example.test")
    merchant_app = create_app(settings, wallet=WalletFixture())
    with TestClient(merchant_app) as owner:
        assert owner.post("/api/auth/register", json={"email": settings.testnet_email, "password": "password-test-123"}).status_code == 201
        store = owner.post("/api/stores", json={"name": "Testnet shop"}).json()["id"]
        product = owner.post(f"/api/stores/{store}/products", json={"name": "Testnet product", "amount": "1"}).json()["id"]
        publication = f"/api/stores/{store}/publication"
        assert owner.patch(publication, json={"published": True, "mode": "testnet"}).status_code == 503
        monkeypatch.setenv("SHIELDPAY_TESTNET_STORE_ADDRESSES", f"{used_history},{fresh}")
        assert owner.patch(publication, json={"published": True, "mode": "testnet"}).status_code == 200
        customer = TestClient(merchant_app)
        public_store = f"/api/storefront/{store}"
        assert customer.get(public_store).json()["mode"] == "testnet"
        order = public_store + "/orders"
        details = {"mode": "testnet", "lines": [{"product_id": product, "quantity": 1}]}
        headers = {"Idempotency-Key": uuid4().hex}
        assert customer.post(order, json={**details, "mode": "demo"}, headers=headers).status_code == 409
        sale = customer.post(order, json=details, headers=headers)
        assert sale.status_code == 201
        assert customer.post(order, json=details, headers=headers).json() == sale.json()
        checkout = f"/api/checkout/{sale.json()['public_id']}"
        assert customer.get(checkout).json()["uri"] == payment_uri(fresh, 100_000_000)
        assert customer.post(order, json=details, headers={"Idempotency-Key": uuid4().hex}).status_code == 503
        assert customer.post(checkout + "/simulate", json={"key": uuid4().hex}).status_code == 409


def test_telegram_uses_approved_chat_and_retries_a_provider_rejection(fixture, monkeypatch):
    import requests
    from shieldpay import notification_channels as channels

    app, client = fixture
    email = "telegram@example.test"
    assert client.post("/api/auth/register", json={"email": email, "password": "password-test-123"}).status_code == 201
    token = "1234:" + "t" * 30
    monkeypatch.setenv("SHIELDPAY_TELEGRAM_BOT_TOKEN", token)
    monkeypatch.setenv("SHIELDPAY_TELEGRAM_CHATS", '{"different@example.test": 42}')
    assert client.put("/api/notification-settings", json={"telegram": True}).status_code == 503
    monkeypatch.setenv("SHIELDPAY_TELEGRAM_CHATS", '{"telegram@example.test": 42}')
    assert client.put("/api/notification-settings", json={"telegram": True}).status_code == 204
    attempts = []

    def provider(_client, url, **kwargs):
        assert url == f"https://api.telegram.org/bot{token}/sendMessage"
        assert kwargs["allow_redirects"] is False
        assert kwargs["json"]["chat_id"] == "42"
        attempts.append(kwargs["json"])
        result = requests.Response()
        result.status_code = 200
        result._content = b'{"ok":false}' if len(attempts) == 1 else b'{"ok":true}'
        return result

    monkeypatch.setattr(requests.Session, "post", provider)
    record = invoice(client).json()
    key = uuid4().hex
    assert transition(client, record["public_id"], key, "observe").status_code == 200
    assert transition(client, record["public_id"], key, "confirm").status_code == 200
    channels.process_notifications(app.state.sessions, app.state.settings)
    assert client.get("/api/notification-settings").json()["deliveries"][0]["status"] == "pending"
    later = now() + 31
    monkeypatch.setattr(channels, "now", lambda: later)
    channels.process_notifications(app.state.sessions, app.state.settings)
    assert len(attempts) == 2
    assert record["public_id"] not in attempts[0]["text"]
    assert client.get("/api/notification-settings").json()["deliveries"][0]["status"] == "delivered"



def test_session_reads_do_not_exhaust_the_authentication_write_limit(fixture):
    _, client = fixture
    demo(client)
    for _ in range(30):
        assert client.get("/api/auth/me").status_code == 200
    assert client.post("/api/auth/logout").status_code == 204
