import base64
import hmac
import json
from secrets import token_bytes, token_hex
from urllib.parse import quote, urlencode

from cryptography.fernet import InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import delete, select, update

from .authentication import claims, db, member, sign_in, verify_password, viewer
from .domain import TotpConfirm, TotpDisable, TotpStart, digest
from .models import AuthSession, LoginEvent, User, now

router = APIRouter(tags=["Account security"])


def lock_user(session, user):
    session.execute(update(User).where(User.id == user.id).values(created=User.created))
    return session.get(User, user.id, populate_existing=True)


def totp(secret, step):
    key = base64.b32decode(secret)
    result = hmac.digest(key, step.to_bytes(8, "big"), "sha1")
    offset = result[-1] & 15
    value = int.from_bytes(result[offset:offset + 4], "big") & 0x7fffffff
    return f"{value % 1_000_000:06d}"


def code_step(secret, code):
    current = now() // 30
    if code and code.isascii() and len(code) == 6 and code.isdigit():
        return next((step for step in (current, current - 1, current + 1)
                     if hmac.compare_digest(totp(secret, step), code)), None)
    return None


def verify_second_factor(user, code, settings):
    if not code or not code.isascii():
        raise HTTPException(401, "Enter your authenticator or recovery code.")
    step = code_step(settings.unseal(user.totp_secret), code)
    if step is not None and (user.totp_last_step is None or step > user.totp_last_step):
        user.totp_last_step = step
        return
    hashes = json.loads(user.recovery_hashes or "[]")
    match = next((value for value in hashes if hmac.compare_digest(value, digest(code.lower()))), None)
    if match:
        hashes.remove(match)
        user.recovery_hashes = json.dumps(hashes)
        return
    raise HTTPException(401, "Invalid or already used verification code.")


@router.get("/api/security")
def account_security(request: Request, user=Depends(viewer), session=Depends(db)):
    current = claims(request)["jti"]
    active = session.scalars(select(AuthSession).where(AuthSession.owner == user.id, AuthSession.expires > now())
                             .order_by(AuthSession.expires.desc())).all()
    entries = session.scalars(select(LoginEvent.created).where(LoginEvent.owner == user.id)
                              .order_by(LoginEvent.created.desc()).limit(30)).all()
    return {"totp": bool(user.totp_secret), "sessions": [{"id": item.id, "current": item.id == current,
                                                         "expires": item.expires} for item in active], "logins": list(entries)}


@router.post("/api/security/sessions/revoke-others", status_code=204)
def revoke_other_sessions(request: Request, user=Depends(viewer), session=Depends(db)):
    revoke_others(session, user.id, claims(request)["jti"])
    session.commit()


def revoke_others(session, owner, current):
    session.execute(delete(AuthSession).where(AuthSession.owner == owner, AuthSession.id != current))


@router.post("/api/auth/totp/setup")
def setup_totp(data: TotpStart, request: Request, user=Depends(member)):
    if not verify_password(user.password_hash, data.password):
        raise HTTPException(401, "Invalid password.")
    if user.totp_secret:
        raise HTTPException(409, "Two-factor authentication is already enabled.")
    secret = base64.b32encode(token_bytes(20)).decode()
    token = request.app.state.settings.seal(json.dumps({
        "kind": "totp-setup", "secret": secret, "session": claims(request)["jti"], "expires": now() + 600,
    }))
    uri = f"otpauth://totp/{quote('ShieldPay:' + user.email, safe='')}?{urlencode({'secret': secret, 'issuer': 'ShieldPay'})}"
    return {"setup": token, "secret": secret, "uri": uri}


@router.post("/api/auth/totp/confirm")
def confirm_totp(data: TotpConfirm, request: Request, response: Response, user=Depends(member), session=Depends(db)):
    settings = request.app.state.settings
    try:
        if not data.setup.startswith("enc:v1:"):
            raise ValueError
        setup = json.loads(settings.unseal(data.setup))
        if setup["kind"] != "totp-setup" or setup["session"] != claims(request)["jti"] or setup["expires"] <= now():
            raise ValueError
    except (InvalidToken, ValueError, KeyError, TypeError):
        raise HTTPException(422, "Authenticator setup has expired. Start again.") from None
    step = code_step(setup["secret"], data.code)
    if step is None:
        raise HTTPException(422, "Enter a valid authenticator code.")
    user = lock_user(session, user)
    if not session.get(AuthSession, claims(request)["jti"], populate_existing=True):
        raise HTTPException(401, "Sign in to continue.")
    if user.totp_secret:
        raise HTTPException(409, "Two-factor authentication is already enabled.")
    codes = [token_hex(10) for _ in range(8)]
    user.totp_secret = settings.seal(setup["secret"])
    user.totp_last_step = step
    user.recovery_hashes = json.dumps([digest(code) for code in codes])
    revoke_others(session, user.id, claims(request)["jti"])
    sign_in(request, response, session, user, record_login=False)
    return {"recovery_codes": codes}


@router.post("/api/auth/totp/disable", status_code=204)
def disable_totp(data: TotpDisable, request: Request, response: Response, user=Depends(member), session=Depends(db)):
    if not verify_password(user.password_hash, data.password):
        raise HTTPException(401, "Invalid password.")
    user = lock_user(session, user)
    if not session.get(AuthSession, claims(request)["jti"], populate_existing=True):
        raise HTTPException(401, "Sign in to continue.")
    if not user.totp_secret:
        raise HTTPException(409, "Two-factor authentication is already disabled.")
    verify_second_factor(user, data.code, request.app.state.settings)
    user.totp_secret = user.totp_last_step = user.recovery_hashes = None
    revoke_others(session, user.id, claims(request)["jti"])
    sign_in(request, response, session, user, record_login=False)
