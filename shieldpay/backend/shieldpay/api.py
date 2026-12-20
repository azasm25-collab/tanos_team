import asyncio
import json
import logging
import os
from collections import Counter
from contextlib import asynccontextmanager, suppress
from datetime import date, timedelta
from uuid import uuid4
import httpx

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Path, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from . import analytics
from .assistant import explain_totals, local_answer
from .authentication import COOKIE, RateLimiter, claims, db, hasher, integration_user, require_mode, sign_in, verify_password, viewer
from .config import Settings, database
from .domain import (AssistantSummary, CatalogProduct, Credentials, DemoPayment, DemoSend, DisclosureInput, InvoiceInput, LoginInput, Mode, NameInput,
                     Question, QuoteInput, ScheduleInput, SendInput, TemplateInput, capability, digest, zatoshi, zec)
from .exchange import Exchange
from .invoices import cancel_invoice, create_invoice, get_public, invoice_view, owned, payments_for, reconcile, simulate
from .localization import language, translated, validation_details
from .models import ApiKey, AuthSession, Disclosure, DisclosureAccess, Invoice, InvoiceEvent, LedgerEntry, Product, Receiver, ScheduleRun, Store, Template, User, now
from .notification_channels import process_notifications, router as channel_router
from .notifications import router as notifications_router
from .receipts import render_receipt
from .recovery import router as recovery_router
from .reports import csv_report, excel_report, pdf_report
from .scheduling import generate_due
from .security import lock_user, router as security_router, verify_second_factor
from .storefront import configured_pool, product_view, router as storefront_router
from .teams import (WORKSPACE_COOKIE, accounting, active_workspace, describe, operations, owner_only,
                    point_of_sale, workspace_read, router as teams_router)
from .wallet import WalletAdapter, payment_uri
from . import lightwallet
from .webhooks import router as webhook_router, send_due

logger = logging.getLogger("shieldpay")


def create_app(settings=None, wallet=None):
    settings = settings or Settings.load()
    wallet = wallet or WalletAdapter(settings)
    exchange = Exchange(os.getenv("COINGECKO_API_KEY", ""))
    ai_key = os.getenv("OPENAI_API_KEY", "")
    ai_model = os.getenv("SHIELDPAY_OPENAI_MODEL", "")

    async def watch(sessions):
        while True:
            with sessions() as session:
                ids = session.scalars(select(Invoice.id).where(Invoice.mode == "testnet", Invoice.expires >= now() - 86400)
                                      .order_by(Invoice.last_scan, Invoice.id).limit(20)).all()
            for id in ids:
                try:
                    with sessions() as session:
                        await reconcile(session, session.get(Invoice, id), wallet, settings.confirmations)
                except HTTPException as failure:
                    logger.info(json.dumps({"event": "wallet_scan_unavailable", "status": failure.status_code}))
                    break
            await asyncio.sleep(max(30, settings.poll_seconds))

    @asynccontextmanager
    async def lifespan(application):
        async def schedule():
            while True:
                await asyncio.sleep(30)
                try:
                    await run_in_threadpool(generate_due, application.state.sessions)
                except Exception as failure:
                    logger.error("schedule_run_failed kind=%s", type(failure).__name__)
                try:
                    await run_in_threadpool(process_notifications, application.state.sessions, settings)
                except Exception as failure:
                    logger.error("notification_worker_failed kind=%s", type(failure).__name__)

        tasks = [asyncio.create_task(schedule())]
        if os.getenv("SHIELDPAY_WEBHOOK_ALLOWLIST"):
            async def webhook_worker():
                async with httpx.AsyncClient(timeout=5, follow_redirects=False, trust_env=False) as client:
                    while True:
                        try:
                            await send_due(application.state.sessions, settings, client)
                        except Exception as failure:
                            logger.error("webhook_worker_failed kind=%s", type(failure).__name__)
                        await asyncio.sleep(15)
            tasks.append(asyncio.create_task(webhook_worker()))
        if wallet.configured and settings.poll_seconds:
            tasks.append(asyncio.create_task(watch(application.state.sessions)))
        try:
            yield
        finally:
            for task in tasks:
                task.cancel()
            for task in tasks:
                with suppress(asyncio.CancelledError):
                    await task

    app = FastAPI(title="ShieldPay API", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json",
                  redoc_url=None, swagger_ui_oauth2_redirect_url="/api/docs/oauth2-redirect", lifespan=lifespan)
    app.state.settings = settings
    app.state.wallet = wallet
    app.state.sessions = database(settings)
    app.include_router(storefront_router)
    app.include_router(security_router)
    app.include_router(notifications_router)
    app.include_router(channel_router)
    app.include_router(webhook_router)
    app.include_router(recovery_router)
    app.include_router(teams_router)
    limiter = RateLimiter()
    checkout_stream_slots = asyncio.Semaphore(64)

    @app.middleware("http")
    async def guard(request, call_next):
        context = str(uuid4())
        origin = request.headers.get("origin")
        host = request.client.host if request.client else "unknown"
        auth_mutation = request.method not in {"GET", "HEAD", "OPTIONS"} and request.url.path.startswith("/api/auth/")
        size = request.headers.get("content-length", "0")
        if not size.isascii() or not size.isdigit() or len(size) > 6 or int(size) > 65_536:
            response = JSONResponse({"detail": translated("Request body is too large.", language(request))}, 413)
        elif request.method not in {"GET", "HEAD", "OPTIONS"} and origin and origin != settings.origin:
            response = JSONResponse({"detail": translated("Origin rejected.", language(request))}, 403)
        elif not limiter.allow(host, "all", 360) or (auth_mutation and not limiter.allow(host, "auth", 25)):
            response = JSONResponse({"detail": translated("Too many requests. Try again in a minute.", language(request))}, 429)
            response.headers["Retry-After"] = "60"
        else:
            try:
                response = await call_next(request)
            except Exception as failure:
                logger.error("request_failed request_id=%s kind=%s", context, type(failure).__name__)
                response = JSONResponse({"detail": translated("ShieldPay could not complete this request.", language(request))}, 500)
        response.headers["X-Request-ID"] = context
        response.headers["Cache-Control"] = "no-store"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        route = request.scope.get("route")
        logger.info(json.dumps({"request_id": context, "method": request.method,
                                "route": getattr(route, "path", "<unmatched>"), "status": response.status_code}))
        return response

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request, error):
        return JSONResponse({"detail": translated(error.detail, language(request))},
                            error.status_code, headers=error.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, error):
        return JSONResponse({"detail": list(validation_details(error.errors(), language(request)))}, 422)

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
    def login(data: LoginInput, request: Request, response: Response, session=Depends(db)):
        user = session.scalar(select(User).where(User.email == data.email))
        verified_hash = user.password_hash if user else None
        if not verify_password(verified_hash, data.password):
            raise HTTPException(401, "Invalid email or password.")
        user = lock_user(session, user)
        if user.password_hash != verified_hash:
            raise HTTPException(401, "Invalid email or password.")
        if user.totp_secret:
            verify_second_factor(user, data.code, settings)
        sign_in(request, response, session, user)
        return {"role": user.role, "email": user.email}

    @app.post("/api/auth/logout", status_code=204, tags=["Authentication"])
    def logout(request: Request, response: Response, session=Depends(db)):
        payload = claims(request)
        if payload and (saved := session.get(AuthSession, payload["jti"])):
            session.delete(saved)
            session.commit()
        response.delete_cookie(COOKIE, httponly=True, secure=settings.secure_cookie, samesite="strict")
        response.delete_cookie(WORKSPACE_COOKIE, httponly=True, secure=settings.secure_cookie, samesite="strict")

    @app.get("/api/auth/me", tags=["Authentication"])
    def me(request: Request, response: Response, user=Depends(viewer), session=Depends(db)):
        owner, role = active_workspace(request, user, session, fallback=True)
        if request.cookies.get(WORKSPACE_COOKIE) not in {None, owner.id}:
            response.delete_cookie(WORKSPACE_COOKIE, httponly=True, secure=settings.secure_cookie, samesite="strict")
        return {"email": user.email, "role": user.role, "workspace": describe(owner, role), "testnet_configured": wallet.configured,
                "assistant_external": bool(ai_key and ai_model) and user.role == "member" and role == "owner",
                "testnet_allowed": owner.role == "member" and (not settings.testnet_email or owner.email == settings.testnet_email)}

    def view(session, invoice, private=False):
        details = invoice_view(invoice, payments_for(session, [invoice.id])[invoice.id], settings, private)
        if invoice.store_id and invoice.order_items:
            store = session.get(Store, invoice.store_id)
            if store and store.published and store.logo:
                details["store_logo"] = f"/api/storefront/{store.id}/logo"
        return details

    def mode_access(user, mode):
        require_mode(settings, user, mode)

    @app.get("/api/rates", tags=["Exchange"])
    async def rates(mode: Mode = "demo", user=Depends(workspace_read)):
        return await exchange.rates(mode)

    @app.get("/api/rates/history", tags=["Exchange"])
    async def rate_history(mode: Mode = "demo", user=Depends(workspace_read)):
        return await exchange.history(mode)

    @app.post("/api/rates/quote", tags=["Exchange"])
    async def quote(data: QuoteInput, user=Depends(point_of_sale)):
        mode_access(user, data.mode)
        return await exchange.quote(data.mode, data.currency, data.amount, user.id, settings)

    def period_bounds(start, end):
        if (start is None) != (end is None) or (start and not timedelta(0) <= end - start < timedelta(days=366)):
            raise HTTPException(422, "Select a date range of up to 366 days.")
        epoch = date(1970, 1, 1)
        return ((start - epoch).days * analytics.DAY, ((end - epoch).days + 1) * analytics.DAY) if start else (None, None)

    @app.get("/api/workspace", tags=["Analytics"])
    def workspace(request: Request, mode: Mode = "demo", days: int = Query(default=30, ge=1, le=366),
                  start: date | None = None, end: date | None = None,
                  user=Depends(workspace_read), session=Depends(db)):
        mode_access(user, mode)
        bounds = period_bounds(start, end)
        rows, invoices = analytics.ledger(session, user.id, mode, settings,
                                        pos_only=request.state.workspace_role == "cashier")
        summary = analytics.overview(rows, invoices, days, *bounds, hourly=days == 1 and start is None)
        stores = dict(session.execute(select(Store.id, Store.name).where(Store.owner == user.id)).all())
        for group in summary["breakdown"]["store_id"]:
            group["name"] = stores.get(group["name"], "Unknown store")
        return {"summary": summary, "transactions": analytics.serialized_rows(rows),
                "invoices": invoices}

    @app.post("/api/invoices", status_code=201, tags=["Invoices"])
    async def new_invoice(data: InvoiceInput, idempotency_key: str | None = Header(None, pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                          user=Depends(operations), session=Depends(db)):
        mode_access(user, data.mode)
        return view(session, await create_invoice(session, user, data, idempotency_key, wallet, settings), True)

    @app.post("/api/pos/invoices", status_code=201, tags=["POS"])
    async def pos_invoice(data: InvoiceInput, idempotency_key: str = Header(pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                          user=Depends(point_of_sale), session=Depends(db)):
        mode_access(user, data.mode)
        return view(session, await create_invoice(session, user, data, idempotency_key, wallet, settings, pos=True), True)

    @app.post("/api/invoices/batch", status_code=201, tags=["Invoices"])
    def batch(data: list[InvoiceInput] = Body(min_length=1, max_length=40), user=Depends(operations), session=Depends(db)):
        created = now()
        if any(item.mode != "demo" or item.address or item.store_id or item.quote_token for item in data):
            raise HTTPException(422, "Batch creation supports standalone Demo invoices.")
        records = [Invoice(owner=user.id, mode="demo", public_id=capability(), title=item.title,
                           recipient=item.recipient, description=settings.seal(item.description), amount=zatoshi(item.amount),
                           created=created, expires=created + item.hours * 3600) for item in data]
        session.add_all(records)
        session.commit()
        return [invoice_view(item, [], settings, private=True) for item in records]

    def accessible_invoice(request, session, id, user):
        invoice = owned(session, Invoice, id, user.id)
        mode_access(user, invoice.mode)
        if request.state.workspace_role == "cashier" and not invoice.pos:
            raise HTTPException(404, "Record not found.")
        return invoice

    @app.get("/api/invoices/{id}", tags=["Invoices"])
    def invoice_detail(request: Request, id: str, user=Depends(workspace_read), session=Depends(db)):
        return view(session, accessible_invoice(request, session, id, user), True)

    @app.get("/api/invoices/{id}/history", tags=["Invoices"])
    def invoice_history(request: Request, id: str, user=Depends(workspace_read), session=Depends(db)):
        invoice = accessible_invoice(request, session, id, user)
        events = [{"status": event.status, "created": event.created} for event in session.scalars(
            select(InvoiceEvent).where(InvoiceEvent.invoice_id == id).order_by(InvoiceEvent.created, InvoiceEvent.id))]
        if view(session, invoice)["status"] == "Expired" and not any(item["status"] == "Expired" for item in events):
            events.append({"status": "Expired", "created": invoice.expires})
        return [{"status": "Pending", "created": invoice.created}, *events]

    @app.post("/api/invoices/{id}/cancel", tags=["Invoices"])
    def invoice_cancel(request: Request, id: str, user=Depends(point_of_sale), session=Depends(db)):
        invoice = accessible_invoice(request, session, id, user)
        mode_access(user, invoice.mode)
        cancel_invoice(session, invoice)
        return view(session, invoice, True)

    @app.get("/api/checkout/{token}", tags=["Checkout"])
    def checkout(token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43,64}$"), session=Depends(db)):
        return view(session, get_public(session, token))

    @app.get("/api/checkout/{token}/events", tags=["Checkout"])
    async def checkout_events(request: Request, token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43,64}$")):
        if checkout_stream_slots.locked():
            raise HTTPException(503, "Checkout streaming is busy. Retry shortly.")
        await checkout_stream_slots.acquire()

        def snapshot():
            with app.state.sessions() as session:
                return json.dumps(view(session, get_public(session, token)))

        try:
            first = await run_in_threadpool(snapshot)
        except BaseException:
            checkout_stream_slots.release()
            raise

        async def stream():
            try:
                previous = first
                yield f"data: {first}\n\n"
                for _ in range(19):
                    await asyncio.sleep(3)
                    if await request.is_disconnected():
                        return
                    current = await run_in_threadpool(snapshot)
                    if current != previous:
                        yield f"data: {current}\n\n"
                        previous = current
                    else:
                        yield ": heartbeat\n\n"
            finally:
                checkout_stream_slots.release()

        return StreamingResponse(stream(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})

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
        await reconcile(session, invoice, wallet, settings.confirmations)
        return view(session, invoice)

    @app.get("/api/invoices/{id}/receipt", tags=["Invoices"])
    def receipt(request: Request, id: str, user=Depends(workspace_read), session=Depends(db)):
        invoice = accessible_invoice(request, session, id, user)
        details = view(session, invoice, True)
        if details["status"] not in {"Paid", "Overpaid"}:
            raise HTTPException(409, "A receipt becomes available after settlement.")
        return Response(render_receipt(invoice, details, locale=language(request)), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="shieldpay-{id}.pdf"'})

    @app.get("/api/checkout/{token}/receipt", tags=["Checkout"])
    def checkout_receipt(request: Request, token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43,64}$"), session=Depends(db)):
        invoice = get_public(session, token)
        details = view(session, invoice)
        if details["status"] not in {"Paid", "Overpaid"}:
            raise HTTPException(409, "A receipt becomes available after settlement.")
        return Response(render_receipt(invoice, details, private=False, locale=language(request)), media_type="application/pdf",
                        headers={"Content-Disposition": 'attachment; filename="shieldpay-receipt.pdf"'})

    @app.post("/api/wallet/testnet/coins", tags=["Wallet"])
    def testnet_coins(data: lightwallet.Address, user=Depends(owner_only)):
        mode_access(user, "testnet")
        return lightwallet.coins(data.address)

    @app.post("/api/wallet/testnet/broadcast", tags=["Wallet"])
    def testnet_broadcast(data: lightwallet.Signed, user=Depends(owner_only)):
        mode_access(user, "testnet")
        return lightwallet.broadcast(data.raw)

    @app.post("/api/wallet/payment-request", tags=["Wallet"])
    async def request_payment(data: SendInput, user=Depends(owner_only)):
        if user.role != "member":
            raise HTTPException(403, "Use a registered account for this action.")
        mode_access(user, "testnet")
        amount = zatoshi(data.amount)
        address, privacy, _ = await wallet.resolve(data.address)
        return {"uri": payment_uri(address, amount), "privacy": privacy, "fee": None, "network": "testnet"}

    @app.post("/api/wallet/demo-send", status_code=201, tags=["Wallet"])
    def demo_send(data: DemoSend, idempotency_key: str = Header(pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                  user=Depends(owner_only), session=Depends(db)):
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
    def disclosures(user=Depends(owner_only), session=Depends(db)):
        items = session.scalars(select(Disclosure).where(Disclosure.owner == user.id)).all()
        count = dict(session.execute(select(DisclosureAccess.disclosure_id, func.count())
                                     .where(DisclosureAccess.disclosure_id.in_([item.id for item in items]))
                                     .group_by(DisclosureAccess.disclosure_id)).all())
        return [{"id": item.id, "revoked": item.revoked, "expires": item.expires,
                 "fields": list(json.loads(settings.unseal(item.snapshot))["values"]),
                 "max_views": item.max_views, "views": count.get(item.id, 0)} for item in items]

    @app.get("/api/privacy/score", tags=["Privacy"])
    def privacy_score(user=Depends(owner_only), session=Depends(db)):
        timestamp = now()
        views = select(func.count()).select_from(DisclosureAccess).where(DisclosureAccess.disclosure_id == Disclosure.id).scalar_subquery()
        active = session.scalars(select(Disclosure).where(
            Disclosure.owner == user.id, Disclosure.revoked.is_(False), Disclosure.expires > timestamp,
            (Disclosure.max_views.is_(None) | (Disclosure.max_views > views)),
        )).all()
        sessions = session.scalar(select(func.count()).select_from(AuthSession).where(
            AuthSession.owner == user.id, AuthSession.expires > timestamp))
        fields = max((len(json.loads(settings.unseal(item.snapshot))["values"]) for item in active), default=0)
        testnet_invoices = session.scalar(select(func.count()).select_from(Invoice).where(
            Invoice.owner == user.id, Invoice.mode == "testnet")) if user.role == "member" else 0
        shielded = select(Receiver.address).where(Receiver.invoice_id == Invoice.id).exists()
        shielded_invoices = session.scalar(select(func.count()).select_from(Invoice).where(
            Invoice.owner == user.id, Invoice.mode == "testnet", shielded)) if testnet_invoices else 0
        link_weight = 20 if testnet_invoices else 30
        session_weight = 40 if user.role == "demo" else 10 if testnet_invoices else 20
        checks = {
            "links": {"points": max(0, link_weight - 10 * len(active)), "max": link_weight, "observed": len(active)},
            "fields": {"points": 30 - 10 * fields, "max": 30, "observed": fields},
            "sessions": {"points": max(0, session_weight - 10 * max(0, sessions - 1)),
                         "max": session_weight, "observed": sessions},
        }
        if user.role != "demo":
            checks["totp"] = {"points": 20 if user.totp_secret else 0, "max": 20, "observed": int(bool(user.totp_secret))}
        if testnet_invoices:
            checks["shielded"] = {"points": (20 * shielded_invoices) // testnet_invoices, "max": 20,
                                  "observed": f"{shielded_invoices}/{testnet_invoices}"}
        return {"score": sum(check["points"] for check in checks.values()), "checks": checks}

    def disclosure_snapshot(data, user, session):
        mode_access(user, data.mode)
        rows, invoices = analytics.ledger(session, user.id, data.mode, settings)
        values = {"received": zec(sum(row["amount"] for row in rows if row["status"] == "Confirmed" and row["amount"] > 0)),
                  "paid": sum(invoice["status"] in {"Paid", "Overpaid"} for invoice in invoices),
                  "outstanding": sum(invoice["status"] not in {"Paid", "Overpaid", "Cancelled"} for invoice in invoices)}
        return {"mode": data.mode, "created": now(), "values": {field: values[field] for field in data.fields}}

    @app.post("/api/disclosures/preview", tags=["Privacy"])
    def disclosure_preview(data: DisclosureInput, user=Depends(owner_only), session=Depends(db)):
        return disclosure_snapshot(data, user, session)

    @app.post("/api/disclosures", status_code=201, tags=["Privacy"])
    def disclose(data: DisclosureInput, user=Depends(owner_only), session=Depends(db)):
        snapshot = disclosure_snapshot(data, user, session)
        token = capability()
        item = Disclosure(owner=user.id, token_hash=digest(token), snapshot=settings.seal(json.dumps(snapshot)),
                          expires=snapshot["created"] + data.hours * 3600, max_views=data.max_views)
        session.add(item)
        session.commit()
        return {"token": token, "id": item.id, "expires": item.expires}

    @app.post("/api/disclosures/{id}/revoke", status_code=204, tags=["Privacy"])
    def revoke_disclosure(id: str, user=Depends(owner_only), session=Depends(db)):
        owned(session, Disclosure, id, user.id).revoked = True
        session.commit()

    @app.get("/api/disclosures/{id}/access", tags=["Privacy"])
    def disclosure_access(id: str, user=Depends(owner_only), session=Depends(db)):
        owned(session, Disclosure, id, user.id)
        return list(session.scalars(select(DisclosureAccess.created).where(DisclosureAccess.disclosure_id == id)
                                    .order_by(DisclosureAccess.created.desc()).limit(100)))

    @app.get("/api/reports/{token}", tags=["Privacy"])
    def report(token: str = Path(pattern=r"^[a-zA-Z0-9_-]{43}$"), session=Depends(db)):
        token_hash = digest(token)
        # UPDATE serializes view accounting on both PostgreSQL and SQLite.
        session.execute(update(Disclosure).where(Disclosure.token_hash == token_hash).values(expires=Disclosure.expires))
        item = session.scalar(select(Disclosure).where(Disclosure.token_hash == token_hash))
        if not item or item.revoked or item.expires <= now() or (
            item.max_views is not None and session.scalar(
                select(func.count()).select_from(DisclosureAccess).where(DisclosureAccess.disclosure_id == item.id)
            ) >= item.max_views
        ):
            raise HTTPException(404, "This report link is unavailable.")
        session.add(DisclosureAccess(disclosure_id=item.id))
        session.commit()
        return {**json.loads(settings.unseal(item.snapshot)), "expires": item.expires}

    @app.get("/api/stores", tags=["Merchant"])
    def stores(request: Request, mode: Mode = "demo", user=Depends(operations), session=Depends(db)):
        mode_access(user, mode)
        items = session.scalars(select(Store).where(Store.owner == user.id)).all()
        grouped = {}
        for product in session.scalars(select(Product).where(Product.store_id.in_([item.id for item in items]))):
            grouped.setdefault(product.store_id, []).append({**product_view(product), "stock": product.stock,
                                                             "image": product.image})
        orders = session.scalars(select(Invoice).where(Invoice.owner == user.id, Invoice.mode == mode,
                                                       Invoice.store_id.is_not(None))).all()
        events = payments_for(session, [order.id for order in orders])
        sales = Counter()
        for order in orders:
            if invoice_view(order, events[order.id], settings)["status"] in {"Paid", "Overpaid"}:
                sales[order.store_id] += 1
        return [{"id": item.id, "name": item.name, "published": item.published, "checkout_mode": item.checkout_mode,
                 "testnet_checkout_configured": bool(configured_pool(request, user)), "description": item.description, "logo": item.logo,
                 "products": grouped.get(item.id, []),
                 "sales": sales[item.id]} for item in items]

    @app.post("/api/stores", status_code=201, tags=["Merchant"])
    def create_store(data: NameInput, user=Depends(operations), session=Depends(db)):
        item = Store(owner=user.id, name=data.name)
        session.add(item)
        session.commit()
        return {"id": item.id, "name": item.name}

    @app.post("/api/stores/{id}/products", status_code=201, tags=["Merchant"])
    def create_product(id: str, data: CatalogProduct, user=Depends(operations), session=Depends(db)):
        owned(session, Store, id, user.id)
        item = Product(store_id=id, name=data.name, amount=zatoshi(data.amount), category=data.category,
                       image=data.image, stock=data.stock)
        session.add(item)
        session.commit()
        return product_view(item)

    @app.get("/api/export.{extension}", tags=["Analytics"])
    def export(request: Request, extension: str = Path(pattern=r"^(csv|xlsx|pdf)$"), mode: Mode = "demo",
               days: int | None = Query(default=None, ge=1, le=366), start: date | None = None, end: date | None = None,
               user=Depends(accounting), session=Depends(db)):
        mode_access(user, mode)
        first, last = period_bounds(start, end)
        rows, invoices = analytics.ledger(session, user.id, mode, settings)
        if extension == "pdf":
            summary = analytics.overview(rows, invoices, days or 30, first, last, hourly=days == 1 and start is None)
            content, content_type = pdf_report(mode, summary, language(request)), "application/pdf"
        else:
            current = now()
            if first is None and days:
                first = current + 1 - analytics.DAY if days == 1 else (current // analytics.DAY - days + 1) * analytics.DAY
                last = current + 1
            matching = analytics.serialized_rows([row for row in rows if first is None or first <= row["created"] < last])
            if extension == "csv":
                content, content_type = csv_report(mode, matching), "text/csv"
            else:
                content = excel_report(mode, matching)
                content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        return Response(content, media_type=content_type,
                        headers={"Content-Disposition": f'attachment; filename="shieldpay-{mode}.{extension}"'})

    @app.post("/api/assistant", tags=["Assistant"])
    def assistant(data: Question, request: Request, user=Depends(accounting), session=Depends(db)):
        mode_access(user, data.mode)
        rows, invoices = analytics.ledger(session, user.id, data.mode, settings)
        return local_answer(data.question, rows, invoices, language(request))

    @app.post("/api/assistant/explain", tags=["Assistant"])
    async def assistant_explain(data: AssistantSummary, user=Depends(owner_only)):
        if user.role != "member":
            raise HTTPException(403, "Use a registered account for this action.")
        mode_access(user, data.mode)
        if not ai_key or not ai_model:
            raise HTTPException(503, "External explanation is unavailable on this deployment.")
        if not limiter.allow(user.id, "assistant-explain", 4):
            raise HTTPException(429, "External explanation limit reached. Retry in a minute.")

        def totals():
            with app.state.sessions() as session:
                rows, invoices = analytics.ledger(session, user.id, data.mode, settings)
                summary = analytics.overview(rows, invoices, 30)
            return {"mode": data.mode, "days": 30, "confirmed_income_zec": summary["received"],
                    "confirmed_expenses_zec": summary["spent"] if data.mode == "demo" else None}

        facts = await run_in_threadpool(totals)
        try:
            explanation = await explain_totals(ai_key, ai_model, facts, data.locale)
        except (httpx.HTTPError, TimeoutError, KeyError, TypeError, ValueError):
            raise HTTPException(503, "External explanation is unavailable. Local analysis is still available.") from None
        if not explanation:
            raise HTTPException(503, "The external provider did not return an explanation.")
        return {"answer": explanation, "engine": "openai", "facts": facts}

    @app.get("/api/templates", tags=["Automation"])
    def templates(user=Depends(operations), session=Depends(db)):
        return [{"id": item.id, "name": item.name, "amount": zec(item.amount), "days": item.interval,
                 "automatic": item.automatic, "remind": item.remind, "next_due": item.next_due} for item in session.scalars(select(Template).where(Template.owner == user.id))]

    @app.post("/api/templates", status_code=201, tags=["Automation"])
    def create_template(data: TemplateInput, user=Depends(operations), session=Depends(db)):
        item = Template(owner=user.id, name=data.name, amount=zatoshi(data.amount),
                        interval=data.days, next_due=now() + data.days * analytics.DAY, automatic=data.automatic, remind=data.remind)
        session.add(item)
        session.commit()
        return {"id": item.id}

    @app.patch("/api/templates/{id}/schedule", tags=["Automation"])
    def set_schedule(id: str, data: ScheduleInput, user=Depends(operations), session=Depends(db)):
        item = owned(session, Template, id, user.id)
        if data.automatic and not item.automatic and item.next_due <= now():
            item.next_due = now() + item.interval * analytics.DAY
        if data.automatic is not None:
            item.automatic = data.automatic
        if data.remind is not None:
            item.remind = data.remind
        session.commit()
        return {"automatic": item.automatic, "remind": item.remind}

    @app.get("/api/schedule-runs", tags=["Automation"])
    def schedule_runs(user=Depends(operations), session=Depends(db)):
        return [{"id": item.id, "name": item.name, "created": item.created, "invoice_id": item.invoice_id}
                for item in session.scalars(select(ScheduleRun).where(ScheduleRun.owner == user.id)
                                            .order_by(ScheduleRun.created.desc()).limit(50))]

    @app.post("/api/templates/{id}/advance", status_code=204, tags=["Automation"])
    def advance_template(id: str, user=Depends(operations), session=Depends(db)):
        item = owned(session, Template, id, user.id)
        item.next_due = now() + item.interval * analytics.DAY
        session.commit()

    @app.delete("/api/templates/{id}", status_code=204, tags=["Automation"])
    def delete_template(id: str, user=Depends(operations), session=Depends(db)):
        session.delete(owned(session, Template, id, user.id))
        session.commit()

    @app.get("/api/keys", tags=["Developer"])
    def keys(user=Depends(owner_only), session=Depends(db)):
        return [{"id": item.id, "name": item.name, "uses": item.uses, "revoked": item.revoked}
                for item in session.scalars(select(ApiKey).where(ApiKey.owner == user.id))]

    @app.post("/api/keys", status_code=201, tags=["Developer"])
    def api_key(data: NameInput, user=Depends(owner_only), session=Depends(db)):
        value = "sp_demo_" + capability()
        session.add(ApiKey(owner=user.id, name=data.name, digest=digest(value)))
        session.commit()
        return {"key": value}

    @app.post("/api/keys/{id}/revoke", status_code=204, tags=["Developer"])
    def revoke_key(id: str, user=Depends(owner_only), session=Depends(db)):
        owned(session, ApiKey, id, user.id).revoked = True
        session.commit()

    @app.post("/api/sandbox/invoices", status_code=201, tags=["Sandbox"])
    async def sandbox_invoice(data: InvoiceInput, idempotency_key: str = Header(pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
                              user=Depends(integration_user), session=Depends(db)):
        if data.mode != "demo":
            raise HTTPException(403, "Sandbox keys only create Demo invoices.")
        return view(session, await create_invoice(session, user, data, idempotency_key, wallet, settings), True)

    return app
