import asyncio
import csv
import io
import json
import logging
from collections import Counter
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Path, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from . import analytics
from .authentication import COOKIE, RateLimiter, claims, db, hasher, integration_user, member, sign_in, verify_password, viewer
from .config import Settings, database
from .domain import (Credentials, DemoPayment, DemoSend, DisclosureInput, InvoiceInput, Mode, NameInput, ProductInput,
                     Question, SendInput, TemplateInput, capability, digest, zatoshi, zec)
from .invoices import create_invoice, get_public, invoice_view, owned, payments_for, reconcile, simulate
from .models import ApiKey, AuthSession, Disclosure, DisclosureAccess, Invoice, LedgerEntry, Product, Store, Template, User, now
from .receipts import render_receipt
from .wallet import WalletAdapter, payment_uri

logger = logging.getLogger("shieldpay")


def create_app(settings=None, wallet=None):
    settings = settings or Settings.load()
    wallet = wallet or WalletAdapter(settings)

    async def watch(sessions):
        while True:
            with sessions() as session:
                ids = session.scalars(select(Invoice.id).where(Invoice.mode == "testnet", Invoice.expires >= now() - 86400)
                                      .order_by(Invoice.last_scan, Invoice.id).limit(20)).all()
            for id in ids:
                try:
                    with sessions() as session:
                        await reconcile(session, session.get(Invoice, id), wallet)
                except HTTPException as failure:
                    logger.info(json.dumps({"event": "wallet_scan_unavailable", "status": failure.status_code}))
                    break
            await asyncio.sleep(max(30, settings.poll_seconds))

    @asynccontextmanager
    async def lifespan(application):
        watcher = asyncio.create_task(watch(application.state.sessions)) if wallet.configured and settings.poll_seconds else None
        yield
        if watcher:
            watcher.cancel()
            with suppress(asyncio.CancelledError):
                await watcher

    app = FastAPI(title="ShieldPay API", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json",
                  redoc_url=None, swagger_ui_oauth2_redirect_url="/api/docs/oauth2-redirect", lifespan=lifespan)
    app.state.settings = settings
    app.state.sessions = database(settings)
    limiter = RateLimiter()

    @app.middleware("http")
    async def guard(request, call_next):
        context = str(uuid4())
        origin = request.headers.get("origin")
        host = request.client.host if request.client else "unknown"
        auth_path = request.url.path.startswith("/api/auth/")
        size = request.headers.get("content-length", "0")
        if not size.isdigit() or len(size) > 6 or int(size) > 65_536:
            response = JSONResponse({"detail": "Request body is too large."}, 413)
        elif request.method not in {"GET", "HEAD", "OPTIONS"} and origin and origin != settings.origin:
            response = JSONResponse({"detail": "Origin rejected."}, 403)
        elif not limiter.allow(host, "all", 360) or (auth_path and not limiter.allow(host, "auth", 25)):
            response = JSONResponse({"detail": "Too many requests. Try again in a minute."}, 429)
            response.headers["Retry-After"] = "60"
        else:
            response = await call_next(request)
        response.headers["X-Request-ID"] = context
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        route = request.scope.get("route")
        logger.info(json.dumps({"request_id": context, "method": request.method,
                                "route": getattr(route, "path", "<unmatched>"), "status": response.status_code}))
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, error):
        return JSONResponse({"detail": [{"field": str(item["loc"][-1]), "message": item["msg"]}
                                        for item in error.errors()]}, 422)

    @app.get("/api/health", tags=["System"])
    def health(session=Depends(db)):
        session.execute(select(1))
        return {"status": "ok", "testnet_configured": wallet.configured}

    @app.post("/api/auth/demo", tags=["Authentication"])
    def demo(request: Request, response: Response, session=Depends(db)):
        user = User(role="demo")
        session.add(user)
        session.flush()
        analytics.seed(session, user)
        sign_in(request, response, session, user)
        return {"role": user.role, "email": user.email}

    @app.post("/api/auth/register", status_code=201, tags=["Authentication"])
    def register(data: Credentials, request: Request, response: Response, session=Depends(db)):
        user = User(email=data.email, password_hash=hasher.hash(data.password))
        session.add(user)
        try:
            session.flush()
        except IntegrityError:
            raise HTTPException(409, "An account already uses this email.") from None
        sign_in(request, response, session, user)
        return {"role": user.role, "email": user.email}

    @app.post("/api/auth/login", tags=["Authentication"])
    def login(data: Credentials, request: Request, response: Response, session=Depends(db)):
        user = session.scalar(select(User).where(User.email == data.email))
        if not verify_password(user.password_hash if user else None, data.password):
            raise HTTPException(401, "Invalid email or password.")
        sign_in(request, response, session, user)
        return {"role": user.role, "email": user.email}

    @app.post("/api/auth/logout", status_code=204, tags=["Authentication"])
    def logout(request: Request, response: Response, session=Depends(db)):
        payload = claims(request)
        if payload and (saved := session.get(AuthSession, payload["jti"])):
            session.delete(saved)
            session.commit()
        response.delete_cookie(COOKIE, httponly=True, secure=settings.secure_cookie, samesite="strict")

    @app.get("/api/auth/me", tags=["Authentication"])
    def me(user=Depends(viewer)):
        return {"email": user.email, "role": user.role, "testnet_configured": wallet.configured,
                "testnet_allowed": user.role == "member" and (not settings.testnet_email or user.email == settings.testnet_email)}

    def view(session, invoice, private=False):
        return invoice_view(invoice, payments_for(session, [invoice.id])[invoice.id], settings, private)

    def mode_access(user, mode):
        if mode == "testnet" and (user.role != "member" or (settings.testnet_email and user.email != settings.testnet_email)):
            raise HTTPException(403, "Use the configured Testnet operator account.")

    @app.get("/api/workspace", tags=["Analytics"])
    def workspace(mode: Mode = "demo", days: int = Query(default=30, ge=7, le=90),
                  user=Depends(viewer), session=Depends(db)):
        mode_access(user, mode)
        rows, invoices = analytics.ledger(session, user.id, mode, settings)
        return {"summary": analytics.overview(rows, invoices, days), "transactions": analytics.serialized_rows(rows),
                "invoices": invoices}

    @app.post("/api/invoices", status_code=201, tags=["Invoices"])
    async def new_invoice(data: InvoiceInput, idempotency_key: str | None = Header(None, pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                          user=Depends(viewer), session=Depends(db)):
        mode_access(user, data.mode)
        return view(session, await create_invoice(session, user, data, idempotency_key, wallet, settings), True)

    @app.post("/api/invoices/batch", status_code=201, tags=["Invoices"])
    def batch(data: list[InvoiceInput] = Body(min_length=1, max_length=40), user=Depends(viewer), session=Depends(db)):
        created = now()
        if any(item.mode != "demo" or item.address or item.store_id for item in data):
            raise HTTPException(422, "Batch creation supports standalone Demo invoices.")
        records = [Invoice(owner=user.id, mode="demo", public_id=capability(), title=item.title,
                           recipient=item.recipient, description=settings.seal(item.description), amount=zatoshi(item.amount),
                           created=created, expires=created + item.hours * 3600) for item in data]
        session.add_all(records)
        session.commit()
        return [invoice_view(item, [], settings, private=True) for item in records]

    @app.get("/api/invoices/{id}", tags=["Invoices"])
    def invoice_detail(id: str, user=Depends(viewer), session=Depends(db)):
        return view(session, owned(session, Invoice, id, user.id), True)

    @app.get("/api/checkout/{token}", tags=["Checkout"])
    def checkout(token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43,64}$"), session=Depends(db)):
        return view(session, get_public(session, token))

    @app.post("/api/checkout/{token}/simulate", tags=["Checkout"])
    def checkout_demo(data: DemoPayment, token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43,64}$"), session=Depends(db)):
        invoice = get_public(session, token)
        simulate(session, invoice, data)
        return view(session, invoice)

    @app.post("/api/checkout/{token}/refresh", tags=["Checkout"])
    async def checkout_refresh(request: Request, token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43,64}$"), session=Depends(db)):
        if not limiter.allow(request.client.host if request.client else "unknown", "wallet", 15):
            raise HTTPException(429, "Wallet refresh limit reached. Try again in a minute.")
        invoice = get_public(session, token)
        await reconcile(session, invoice, wallet)
        return view(session, invoice)

    @app.get("/api/invoices/{id}/receipt", tags=["Invoices"])
    def receipt(id: str, user=Depends(viewer), session=Depends(db)):
        invoice = owned(session, Invoice, id, user.id)
        details = view(session, invoice, True)
        if details["status"] not in {"Paid", "Overpaid"}:
            raise HTTPException(409, "A receipt becomes available after settlement.")
        return Response(render_receipt(invoice, details), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="shieldpay-{id}.pdf"'})

    @app.post("/api/wallet/payment-request", tags=["Wallet"])
    async def request_payment(data: SendInput, user=Depends(member)):
        mode_access(user, "testnet")
        amount = zatoshi(data.amount)
        address, privacy, _ = await wallet.resolve(data.address)
        return {"uri": payment_uri(address, amount), "privacy": privacy, "fee": None, "network": "testnet"}

    @app.post("/api/wallet/demo-send", status_code=201, tags=["Wallet"])
    def demo_send(data: DemoSend, idempotency_key: str = Header(pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                  user=Depends(viewer), session=Depends(db)):
        amount = zatoshi(data.amount)
        event_id = digest(f"demo-send:{user.id}:{idempotency_key}")[:32]
        session.execute(update(User).where(User.id == user.id).values(created=User.created))
        entry = session.get(LedgerEntry, event_id)
        if entry:
            if entry.title != data.reference or entry.amount != -amount:
                raise HTTPException(409, "This idempotency key was used with a different Demo transfer.")
            return {"id": entry.id, "amount": zec(entry.amount), "mode": "demo"}
        rows, _ = analytics.ledger(session, user.id, "demo", settings)
        available = sum(row["amount"] for row in rows if row["status"] == "Confirmed")
        if amount > available:
            raise HTTPException(409, "Insufficient Demo balance.")
        session.add(LedgerEntry(id=event_id, owner=user.id, title=data.reference,
                                category=analytics.category(data.reference), amount=-amount))
        session.commit()
        return {"id": event_id, "amount": zec(-amount), "mode": "demo"}

    @app.get("/api/disclosures", tags=["Privacy"])
    def disclosures(user=Depends(viewer), session=Depends(db)):
        items = session.scalars(select(Disclosure).where(Disclosure.owner == user.id)).all()
        count = dict(session.execute(select(DisclosureAccess.disclosure_id, func.count())
                                     .where(DisclosureAccess.disclosure_id.in_([item.id for item in items]))
                                     .group_by(DisclosureAccess.disclosure_id)).all())
        return [{"id": item.id, "revoked": item.revoked, "expires": item.expires,
                 "fields": list(json.loads(settings.unseal(item.snapshot))["values"]),
                 "views": count.get(item.id, 0)} for item in items]

    @app.post("/api/disclosures", status_code=201, tags=["Privacy"])
    def disclose(data: DisclosureInput, user=Depends(viewer), session=Depends(db)):
        mode_access(user, data.mode)
        rows, invoices = analytics.ledger(session, user.id, data.mode, settings)
        values = {"received": zec(sum(row["amount"] for row in rows if row["status"] == "Confirmed" and row["amount"] > 0)),
                  "paid": sum(invoice["status"] in {"Paid", "Overpaid"} for invoice in invoices),
                  "outstanding": sum(invoice["status"] not in {"Paid", "Overpaid"} for invoice in invoices)}
        token = capability()
        snapshot = {"mode": data.mode, "created": now(), "values": {field: values[field] for field in data.fields}}
        item = Disclosure(owner=user.id, token_hash=digest(token), snapshot=settings.seal(json.dumps(snapshot)),
                          expires=now() + data.hours * 3600)
        session.add(item)
        session.commit()
        return {"token": token, "id": item.id, "expires": item.expires}

    @app.post("/api/disclosures/{id}/revoke", status_code=204, tags=["Privacy"])
    def revoke_disclosure(id: str, user=Depends(viewer), session=Depends(db)):
        owned(session, Disclosure, id, user.id).revoked = True
        session.commit()

    @app.get("/api/disclosures/{id}/access", tags=["Privacy"])
    def disclosure_access(id: str, user=Depends(viewer), session=Depends(db)):
        owned(session, Disclosure, id, user.id)
        return list(session.scalars(select(DisclosureAccess.created).where(DisclosureAccess.disclosure_id == id)
                                    .order_by(DisclosureAccess.created.desc()).limit(100)))

    @app.get("/api/reports/{token}", tags=["Privacy"])
    def report(token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43}$"), session=Depends(db)):
        item = session.scalar(select(Disclosure).where(Disclosure.token_hash == digest(token)).with_for_update())
        if not item or item.revoked or item.expires <= now():
            raise HTTPException(404, "This report link is unavailable.")
        session.add(DisclosureAccess(disclosure_id=item.id))
        session.commit()
        return {**json.loads(settings.unseal(item.snapshot)), "expires": item.expires}

    @app.get("/api/stores", tags=["Merchant"])
    def stores(mode: Mode = "demo", user=Depends(viewer), session=Depends(db)):
        mode_access(user, mode)
        items = session.scalars(select(Store).where(Store.owner == user.id)).all()
        grouped = {}
        for product in session.scalars(select(Product).where(Product.store_id.in_([item.id for item in items]))):
            grouped.setdefault(product.store_id, []).append({"id": product.id, "name": product.name,
                                                             "amount": zec(product.amount)})
        orders = session.scalars(select(Invoice).where(Invoice.owner == user.id, Invoice.mode == mode,
                                                       Invoice.store_id.is_not(None))).all()
        events = payments_for(session, [order.id for order in orders])
        sales = Counter()
        for order in orders:
            if invoice_view(order, events[order.id], settings)["status"] in {"Paid", "Overpaid"}:
                sales[order.store_id] += 1
        return [{"id": item.id, "name": item.name, "products": grouped.get(item.id, []),
                 "sales": sales[item.id]} for item in items]

    @app.post("/api/stores", status_code=201, tags=["Merchant"])
    def create_store(data: NameInput, user=Depends(viewer), session=Depends(db)):
        item = Store(owner=user.id, name=data.name)
        session.add(item)
        session.commit()
        return {"id": item.id, "name": item.name}

    @app.post("/api/stores/{id}/products", status_code=201, tags=["Merchant"])
    def create_product(id: str, data: ProductInput, user=Depends(viewer), session=Depends(db)):
        owned(session, Store, id, user.id)
        item = Product(store_id=id, name=data.name, amount=zatoshi(data.amount))
        session.add(item)
        session.commit()
        return {"id": item.id, "name": item.name, "amount": zec(item.amount)}

    @app.get("/api/export.csv", tags=["Analytics"])
    def export(mode: Mode = "demo", user=Depends(viewer), session=Depends(db)):
        mode_access(user, mode)
        rows, _ = analytics.ledger(session, user.id, mode, settings)
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(["mode", "reference", "category", "amount_zec", "status", "timestamp_utc"])
        for row in analytics.serialized_rows(rows):
            title = row["title"]
            if title.lstrip().startswith(("=", "+", "-", "@")) or title.startswith(("\t", "\r", "\n")):
                title = "'" + title
            writer.writerow([mode, title, row["category"], row["amount"], row["status"], row["created"]])
        return Response(output.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": f'attachment; filename="shieldpay-{mode}.csv"'})

    @app.post("/api/assistant", tags=["Assistant"])
    def assistant(data: Question, user=Depends(viewer), session=Depends(db)):
        mode_access(user, data.mode)
        rows, invoices = analytics.ledger(session, user.id, data.mode, settings)
        return {"answer": analytics.answer(data.question, rows, invoices), "engine": "local_rules"}

    @app.get("/api/templates", tags=["Automation"])
    def templates(user=Depends(viewer), session=Depends(db)):
        return [{"id": item.id, "name": item.name, "amount": zec(item.amount), "days": item.interval,
                 "next_due": item.next_due} for item in session.scalars(select(Template).where(Template.owner == user.id))]

    @app.post("/api/templates", status_code=201, tags=["Automation"])
    def create_template(data: TemplateInput, user=Depends(viewer), session=Depends(db)):
        item = Template(owner=user.id, name=data.name, amount=zatoshi(data.amount),
                        interval=data.days, next_due=now() + data.days * analytics.DAY)
        session.add(item)
        session.commit()
        return {"id": item.id}

    @app.post("/api/templates/{id}/advance", status_code=204, tags=["Automation"])
    def advance_template(id: str, user=Depends(viewer), session=Depends(db)):
        item = owned(session, Template, id, user.id)
        item.next_due = now() + item.interval * analytics.DAY
        session.commit()

    @app.delete("/api/templates/{id}", status_code=204, tags=["Automation"])
    def delete_template(id: str, user=Depends(viewer), session=Depends(db)):
        session.delete(owned(session, Template, id, user.id))
        session.commit()

    @app.get("/api/keys", tags=["Developer"])
    def keys(user=Depends(viewer), session=Depends(db)):
        return [{"id": item.id, "name": item.name, "uses": item.uses, "revoked": item.revoked}
                for item in session.scalars(select(ApiKey).where(ApiKey.owner == user.id))]

    @app.post("/api/keys", status_code=201, tags=["Developer"])
    def api_key(data: NameInput, user=Depends(viewer), session=Depends(db)):
        value = "sp_demo_" + capability()
        session.add(ApiKey(owner=user.id, name=data.name, digest=digest(value)))
        session.commit()
        return {"key": value}

    @app.post("/api/keys/{id}/revoke", status_code=204, tags=["Developer"])
    def revoke_key(id: str, user=Depends(viewer), session=Depends(db)):
        owned(session, ApiKey, id, user.id).revoked = True
        session.commit()

    @app.post("/api/sandbox/invoices", status_code=201, tags=["Sandbox"])
    async def sandbox_invoice(data: InvoiceInput, idempotency_key: str = Header(pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                              user=Depends(integration_user), session=Depends(db)):
        if data.mode != "demo":
            raise HTTPException(403, "Sandbox keys only create Demo invoices.")
        return view(session, await create_invoice(session, user, data, idempotency_key, wallet, settings), True)

    return app
