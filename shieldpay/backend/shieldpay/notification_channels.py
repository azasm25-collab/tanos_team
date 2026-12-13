from email.errors import MessageError
from base64 import urlsafe_b64decode, urlsafe_b64encode
import json
import os
import re
from typing import Literal
from urllib.parse import urlsplit

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from py_vapid import Vapid
from pywebpush import WebPushException, webpush
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
import requests

from .analytics import DAY, ledger
from .authentication import db, member, require_mode
from .domain import Input, digest, zec
from .models import Invoice, InvoiceEvent, NotificationDelivery, NotificationPreference, PushSubscription, Template, User, now
from .recovery import deliver_mail, recovery_enabled
from .security import lock_user

router = APIRouter(prefix="/api/notification-settings", tags=["Notifications"])
PAYMENT_EVENTS = ("Paid", "Underpaid", "Overpaid", "Expiring")
MAX_ATTEMPTS = 5
PUSH_PATHS = {"fcm.googleapis.com": "/fcm/send/", "updates.push.services.mozilla.com": "/wpush/",
              "web.push.apple.com": "/"}
MESSAGES = {
    "en": {"Paid": "Payment received", "Underpaid": "Invoice underpaid", "Overpaid": "Invoice overpaid",
           "Expiring": "Invoice expires within an hour", "Report": "Daily receipts report", "Reminder": "Scheduled invoice reminder",
           "detail": "Open ShieldPay to review your workspace.", "report": "{count} confirmed receipts · {total} ZEC"},
    "ru": {"Paid": "Платёж получен", "Underpaid": "Счёт оплачен частично", "Overpaid": "Счёт оплачен с переплатой",
           "Expiring": "Срок счёта истекает в течение часа", "Report": "Ежедневный отчёт о поступлениях", "Reminder": "Пора выставить регулярный счёт",
           "detail": "Откройте рабочее пространство ShieldPay.", "report": "Подтверждённые поступления: {count} · {total} ZEC"},
    "kk": {"Paid": "Төлем түсті", "Underpaid": "Шот толық төленбеді", "Overpaid": "Шот артық төленді",
           "Expiring": "Шоттың мерзімі бір сағат ішінде аяқталады", "Report": "Түсімдердің күнделікті есебі", "Reminder": "Қайталанатын шот жасау уақыты келді",
           "detail": "ShieldPay жұмыс кеңістігін ашыңыз.", "report": "Расталған түсімдер: {count} · {total} ZEC"},
}


class PreferenceInput(Input):
    email: bool = False
    telegram: bool = False
    report_hour: int | None = Field(default=None, ge=0, le=23)
    locale: Literal["en", "ru", "kk"] = "en"


class PushKeys(Input):
    p256dh: str = Field(pattern=r"^[a-zA-Z0-9_-]{87}$")
    auth: str = Field(pattern=r"^[a-zA-Z0-9_-]{22}$")


class PushInput(Input):
    locale: Literal["en", "ru", "kk"] = "en"
    endpoint: str = Field(min_length=20, max_length=2048)
    keys: PushKeys
    expirationTime: int | None = None


def push_endpoint(endpoint):
    try:
        url = urlsplit(endpoint)
        return (url.scheme == "https" and url.netloc in PUSH_PATHS and url.path.startswith(PUSH_PATHS[url.netloc])
                and not url.fragment and not re.search(r"[\s\\]", endpoint))
    except ValueError:
        return False


def telegram_config(user):
    token = os.getenv("SHIELDPAY_TELEGRAM_BOT_TOKEN", "")
    if not re.fullmatch(r"[0-9]+:[A-Za-z0-9_-]{20,}", token):
        return None
    try:
        chat = json.loads(os.getenv("SHIELDPAY_TELEGRAM_CHATS", "{}")).get(user.email)
        if re.fullmatch(r"-?[1-9][0-9]{0,19}", str(chat)):
            return token, str(chat)
    except (ValueError, AttributeError):
        pass
    return None


def push_config(settings):
    private = os.getenv("SHIELDPAY_VAPID_PRIVATE_KEY", "")
    subject = os.getenv("SHIELDPAY_VAPID_SUBJECT", "")
    origin = urlsplit(settings.origin)
    secure = origin.scheme == "https" or origin.hostname in {"localhost", "127.0.0.1"}
    if not secure or not re.fullmatch(r"[a-zA-Z0-9_-]{43}", private) or not re.fullmatch(r"mailto:[^@\s]+@[^@\s]+", subject):
        return None
    try:
        key = Vapid.from_raw(private.encode("ascii"))
        public = key.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        return key, subject, urlsafe_b64encode(public).decode().rstrip("=")
    except (ValueError, TypeError):
        return None


@router.get("")
def settings_view(request: Request, user=Depends(member), session=Depends(db)):
    settings = request.app.state.settings
    pref = session.get(NotificationPreference, user.id)
    push = push_config(settings)
    return {
        "email_configured": recovery_enabled(settings.origin),
        "telegram_configured": telegram_config(user) is not None,
        "push_public_key": push[2] if push else None,
        "email": pref.email if pref else False,
        "telegram": pref.telegram if pref else False,
        "report_hour": pref.report_hour if pref else None,
        "subscriptions": [{"id": sub.id, "created": sub.since} for sub in session.scalars(
            select(PushSubscription).where(PushSubscription.owner == user.id)
            .order_by(PushSubscription.since.desc()))],
        "deliveries": [{"channel": item.channel, "kind": item.kind, "mode": item.mode,
                         "created": item.created, "status": "delivered" if item.delivered else (
                             "failed" if item.attempts >= MAX_ATTEMPTS or item.created < now() - DAY else "pending")}
                        for item in session.scalars(select(NotificationDelivery).where(NotificationDelivery.owner == user.id)
                            .order_by(NotificationDelivery.created.desc(), NotificationDelivery.id.desc()).limit(20))],
    }


@router.put("", status_code=204)
def save_preferences(data: PreferenceInput, request: Request, user=Depends(member), session=Depends(db)):
    if (data.email or data.report_hour is not None) and not recovery_enabled(request.app.state.settings.origin):
        raise HTTPException(503, "Email delivery is not configured.")
    if data.telegram and not telegram_config(user):
        raise HTTPException(503, "Telegram delivery is not configured for this account.")
    lock_user(session, user)
    old = session.get(NotificationPreference, user.id)
    since = old.since if old and (old.email, old.telegram, old.report_hour) == (data.email, data.telegram, data.report_hour) else now()
    session.merge(NotificationPreference(owner=user.id, since=since, **data.model_dump()))
    session.commit()


@router.post("/push", status_code=201)
def subscribe(data: PushInput, request: Request, user=Depends(member), session=Depends(db)):
    settings = request.app.state.settings
    if not push_config(settings):
        raise HTTPException(503, "Browser Push is not configured.")
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), urlsafe_b64decode(data.keys.p256dh + "="))
    except ValueError:
        raise HTTPException(422, "Invalid push subscription key.") from None
    if not push_endpoint(data.endpoint):
        raise HTTPException(422, "Unsupported browser push service.")
    lock_user(session, user)
    subscription_id = digest(data.endpoint)
    existing = session.get(PushSubscription, subscription_id)
    if existing and existing.owner != user.id:
        raise HTTPException(409, "This browser subscription belongs to another account.")
    if not existing and session.scalar(select(func.count()).select_from(PushSubscription).where(
            PushSubscription.owner == user.id)) >= 10:
        raise HTTPException(409, "Remove an existing browser subscription first.")
    session.merge(PushSubscription(id=subscription_id, owner=user.id, since=existing.since if existing else now(),
                                   config=settings.seal(data.model_dump_json())))
    try:
        session.commit()
    except IntegrityError:
        raise HTTPException(409, "This browser subscription already exists.") from None
    return {"id": subscription_id}


@router.delete("/push/{subscription_id}", status_code=204)
def unsubscribe(subscription_id: str, user=Depends(member), session=Depends(db)):
    subscription = session.get(PushSubscription, subscription_id)
    if not subscription or subscription.owner != user.id:
        raise HTTPException(404, "Browser subscription not found.")
    session.delete(subscription)
    session.commit()


def persist_reminders(sessions, settings, timestamp):
    existing = select(InvoiceEvent.id).where(InvoiceEvent.invoice_id == Invoice.id, InvoiceEvent.status == "Expiring").exists()
    with sessions() as session:
        invoices = session.scalars(select(Invoice).where(Invoice.expires > timestamp,
            Invoice.expires <= timestamp + 3600, Invoice.cancelled.is_(False), ~existing)).all()
        from .invoices import payments_for, status_from_payments
        payments = payments_for(session, [invoice.id for invoice in invoices])
        for invoice in invoices:
            threshold = settings.confirmations if invoice.mode == "testnet" else 2
            if status_from_payments(invoice, payments[invoice.id], threshold) not in {"Pending", "Underpaid", "Confirming"}:
                continue
            try:
                with session.begin_nested():
                    session.add(InvoiceEvent(id=digest(f"expiry:{invoice.id}")[:32], invoice_id=invoice.id,
                                             status="Expiring", created=timestamp))
            except IntegrityError:
                pass
        session.commit()


def claim(sessions, identifier, owner, channel, kind, mode, created, timestamp):
    with sessions() as session:
        if not session.get(NotificationDelivery, identifier):
            try:
                session.add(NotificationDelivery(id=identifier, owner=owner, channel=channel,
                                                 kind=kind, mode=mode, created=created, next_attempt=timestamp))
                session.commit()
            except IntegrityError:
                session.rollback()
        acquired = session.execute(update(NotificationDelivery).where(
            NotificationDelivery.id == identifier, NotificationDelivery.delivered.is_(False),
            NotificationDelivery.attempts < MAX_ATTEMPTS, NotificationDelivery.next_attempt <= timestamp,
        ).values(next_attempt=timestamp + 120)).rowcount
        session.commit()
        return timestamp + 120 if acquired else None


class NoRedirectSession(requests.Session):
    def post(self, url, **kwargs):
        return super().post(url, allow_redirects=False, **kwargs)


def send_push(config, subscription, text):
    key, subject, _ = config
    if not push_endpoint(subscription["endpoint"]):
        return False, True
    with NoRedirectSession() as client:
        client.trust_env = False
        try:
            response = webpush(subscription, json.dumps({"text": text}), vapid_private_key=key,
                               vapid_claims={"sub": subject}, timeout=8, ttl=300, requests_session=client)
            return 200 <= response.status_code < 300, False
        except WebPushException as error:
            return False, error.response is not None and error.response.status_code in {404, 410}


def send(sessions, settings, user, pref, push, channel, kind, mode, suffix, created, timestamp, report=None):
    target = push.id if push else channel
    identifier = digest(f"{user.id}:{target}:{suffix}")
    lease = claim(sessions, identifier, user.id, channel, kind, mode, created, timestamp)
    if not lease:
        return
    subscription = json.loads(settings.unseal(push.config)) if push else None
    language = subscription.get("locale", "en") if subscription else pref.locale if pref else "en"
    phrases = MESSAGES[language]
    marker = {"demo": "Demo Mode", "testnet": "Zcash Testnet"}.get(mode)
    title = f"ShieldPay · {marker} · {phrases[kind]}" if marker else f"ShieldPay · {phrases[kind]}"
    text = title + "\n" + (report or phrases["detail"]) + "\n" + settings.origin + "/app/overview"
    delivered = expired = False
    try:
        if channel == "email":
            delivered = deliver_mail(user.email, title, text)
        elif channel == "telegram":
            token, chat = telegram_config(user)
            with NoRedirectSession() as client:
                client.trust_env = False
                response = client.post(f"https://api.telegram.org/bot{token}/sendMessage",
                                       json={"chat_id": chat, "text": text}, timeout=8)
                delivered = 200 <= response.status_code < 300 and response.json().get("ok") is True
        else:
            delivered, expired = send_push(push_config(settings), subscription, title)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, MessageError, requests.RequestException):
        pass
    with sessions() as session:
        item = session.get(NotificationDelivery, identifier)
        if item and item.next_attempt == lease:
            item.attempts = MAX_ATTEMPTS if expired else item.attempts + 1
            item.next_attempt = now() + 30 * 2 ** (item.attempts - 1)
            item.delivered = delivered
            if expired and (subscription := session.get(PushSubscription, push.id)):
                session.delete(subscription)
            session.commit()


def process_notifications(sessions, settings):
    timestamp = now()
    persist_reminders(sessions, settings, timestamp)
    with sessions() as session:
        owners = session.scalars(select(User).where(User.role == "member", (
            select(NotificationPreference.owner).where(NotificationPreference.owner == User.id).exists() |
            select(PushSubscription.id).where(PushSubscription.owner == User.id).exists()
        ))).all()
        for user in owners:
            pref = session.get(NotificationPreference, user.id)
            browser = session.scalars(select(PushSubscription).where(PushSubscription.owner == user.id)).all() if push_config(settings) else []
            email = bool(pref and recovery_enabled(settings.origin))
            telegram = bool(pref and pref.telegram and telegram_config(user))
            channels = [("push", sub, sub.since) for sub in browser]
            if email and pref.email:
                channels.append(("email", None, pref.since))
            if telegram:
                channels.append(("telegram", None, pref.since))
            if channels:
                events = session.execute(select(InvoiceEvent, Invoice.mode, Invoice.expires).join(Invoice).where(
                    Invoice.owner == user.id, InvoiceEvent.status.in_(PAYMENT_EVENTS),
                    InvoiceEvent.created >= max(timestamp - DAY, min(channel[2] for channel in channels)),
                ).order_by(InvoiceEvent.created)).all()
                due_templates = session.scalars(select(Template).where(
                    Template.owner == user.id, Template.remind.is_(True), Template.automatic.is_(False),
                    Template.next_due.between(timestamp - DAY, timestamp),
                )).all()
                for item in due_templates:
                    for channel, push, since in channels:
                        if item.next_due >= since:
                            send(sessions, settings, user, pref, push, channel, "Reminder", None,
                                 f"schedule:{item.id}:{item.next_due}", item.next_due, timestamp)
                for event, mode, expires in events:
                    if event.status == "Expiring" and expires <= timestamp:
                        continue
                    for channel, push, since in channels:
                        if event.created >= since:
                            send(sessions, settings, user, pref, push, channel, event.status, mode, event.id, event.created, timestamp)
            if email and pref.report_hour is not None:
                today = timestamp // DAY * DAY
                due = today + pref.report_hour * 3600
                if pref.since <= due <= timestamp:
                    for mode in ("demo", "testnet"):
                        try:
                            require_mode(settings, user, mode)
                        except HTTPException:
                            continue
                        rows, _ = ledger(session, user.id, mode, settings)
                        receipts = [row["amount"] for row in rows if today - DAY <= row["created"] < today
                                    and row["status"] == "Confirmed" and row["amount"] > 0]
                        if mode == "testnet" and not receipts:
                            continue
                        report = MESSAGES[pref.locale]["report"].format(count=len(receipts), total=zec(sum(receipts)))
                        send(sessions, settings, user, pref, None, "email", "Report", mode, f"report:{mode}:{today}", due, timestamp, report)
