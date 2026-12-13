import logging
import os
import smtplib
import ssl
from email.headerregistry import Address
from email.errors import MessageError
from email.message import EmailMessage
from urllib.parse import urlsplit

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy import delete, select

from .authentication import db, hasher
from .domain import AccountEmail, PasswordChange, capability, digest
from .models import AuthSession, PasswordReset, User, now
from .security import lock_user

logger = logging.getLogger("shieldpay")
router = APIRouter(tags=["Authentication"])


def recovery_enabled(origin):
    url = urlsplit(origin)
    return (url.scheme == "https" or (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"})) and bool(
        os.getenv("SHIELDPAY_SMTP_HOST") and os.getenv("SHIELDPAY_SMTP_FROM")
    )


def deliver_mail(recipient, subject, text):
    address = Address(addr_spec=recipient)
    sender = Address(addr_spec=os.environ["SHIELDPAY_SMTP_FROM"])
    if address.addr_spec != recipient:
        return False
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = sender, address, subject
    message.set_content(text)
    user = os.getenv("SHIELDPAY_SMTP_USER")
    with smtplib.SMTP_SSL(os.environ["SHIELDPAY_SMTP_HOST"], int(os.getenv("SHIELDPAY_SMTP_PORT", "465")),
                          timeout=8, context=ssl.create_default_context()) as client:
        if user:
            client.login(user, os.environ["SHIELDPAY_SMTP_PASSWORD"])
        client.send_message(message, from_addr=sender.addr_spec, to_addrs=[address.addr_spec])
    return True


def send_message(recipient, subject, text):
    try:
        deliver_mail(recipient, subject, text)
    except (OSError, ValueError, KeyError, MessageError) as error:
        logger.error("mail_delivery_failed kind=%s", type(error).__name__)


@router.get("/api/auth/recovery")
def recovery_status(request: Request):
    return {"enabled": recovery_enabled(request.app.state.settings.origin)}


@router.post("/api/auth/recovery/request", status_code=202)
def request_reset(data: AccountEmail, request: Request, tasks: BackgroundTasks, session=Depends(db)):
    origin = request.app.state.settings.origin
    if not recovery_enabled(origin):
        raise HTTPException(503, "Password recovery is unavailable on this deployment.")
    user = session.scalar(select(User).where(User.email == data.email))
    if user:
        lock_user(session, user)
        reset = session.get(PasswordReset, user.id)
        timestamp = now()
        if not reset or reset.requested <= timestamp - 300:
            token = capability()
            if not reset:
                reset = PasswordReset(owner=user.id)
                session.add(reset)
            reset.token_hash, reset.requested, reset.expires = digest(token), timestamp, timestamp + 1800
            session.commit()
            tasks.add_task(send_message, user.email, "ShieldPay password reset",
                           f"Reset your ShieldPay password within 30 minutes:\n{origin}/reset-password#{token}\n\n"
                           "If you did not request a reset, ignore this message.")
    return {"accepted": True}


@router.post("/api/auth/recovery/complete", status_code=204)
def reset_password(data: PasswordChange, request: Request, tasks: BackgroundTasks, session=Depends(db)):
    token_hash = digest(data.token)
    candidate = session.scalar(select(PasswordReset).where(PasswordReset.token_hash == token_hash))
    if not candidate or not candidate.expires > now():
        raise HTTPException(422, "The recovery link is invalid or has expired.")
    user = lock_user(session, session.get(User, candidate.owner))
    reset = session.get(PasswordReset, user.id, populate_existing=True)
    if not reset or reset.token_hash != token_hash or reset.expires <= now():
        raise HTTPException(422, "The recovery link is invalid or has expired.")
    user.password_hash = hasher.hash(data.password)
    session.delete(reset)
    session.execute(delete(AuthSession).where(AuthSession.owner == user.id))
    session.commit()
    if recovery_enabled(request.app.state.settings.origin):
        tasks.add_task(send_message, user.email, "ShieldPay password changed",
                       "A recovery link was used to change your ShieldPay password. Previous sessions were ended.")
