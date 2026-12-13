from collections import defaultdict, deque
from threading import Lock
from time import monotonic

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy import select, update

from .domain import digest
from .models import ApiKey, AuthSession, LoginEvent, User, now, uid

COOKIE = "shieldpay_session"
SESSION_TTL = 12 * 3600
hasher = PasswordHasher()
dummy_hash = hasher.hash("shieldpay-timing-placeholder")


def db(request: Request):
    with request.app.state.sessions() as session:
        yield session


def verify_password(stored, password):
    try:
        verified = hasher.verify(stored or dummy_hash, password)
    except (VerificationError, InvalidHashError):
        return False
    return bool(stored and verified)


def sign_in(request: Request, response: Response, session, user, *, record_login=True):
    settings = request.app.state.settings
    session_id, expires = uid(), now() + SESSION_TTL
    current = claims(request)
    if current:
        previous = session.get(AuthSession, current["jti"])
        if previous:
            session.delete(previous)
    session.add(AuthSession(id=session_id, owner=user.id, expires=expires))
    if record_login and user.role == "member":
        session.add(LoginEvent(owner=user.id))
    session.commit()
    token = jwt.encode({"sub": user.id, "jti": session_id, "exp": expires, "aud": "shieldpay"},
                       settings.secret, algorithm="HS256")
    response.delete_cookie("shieldpay_workspace", httponly=True, secure=settings.secure_cookie, samesite="strict")
    response.set_cookie(COOKIE, token, max_age=SESSION_TTL, httponly=True, secure=settings.secure_cookie, samesite="strict")


def claims(request: Request):
    try:
        return jwt.decode(request.cookies.get(COOKIE, ""), request.app.state.settings.secret,
                          algorithms=["HS256"], audience="shieldpay", options={"require": ["sub", "jti", "exp"]})
    except jwt.InvalidTokenError:
        return None


def viewer(request: Request, session=Depends(db)):
    payload = claims(request)
    if payload:
        saved = session.get(AuthSession, payload["jti"])
        if saved and saved.owner == payload["sub"] and saved.expires > now():
            user = session.get(User, saved.owner)
            if user:
                return user
    raise HTTPException(401, "Sign in to continue.")


def member(user=Depends(viewer)):
    if user.role != "member":
        raise HTTPException(403, "Use a registered account for Testnet.")
    return user


def require_mode(settings, user, mode):
    if mode == "testnet" and (user.role != "member" or (settings.testnet_email and user.email != settings.testnet_email)):
        raise HTTPException(403, "Use the configured Testnet operator account.")


sandbox_bearer = HTTPBearer(auto_error=False, scheme_name="SandboxKey")


def integration_user(auth: HTTPAuthorizationCredentials | None = Depends(sandbox_bearer), session=Depends(db)):
    value = auth.credentials if auth else ""
    if not value.startswith("sp_demo_") or len(value) > 90:
        raise HTTPException(401, "A sandbox API key is required.")
    key = session.scalar(select(ApiKey).where(ApiKey.digest == digest(value), ApiKey.revoked.is_(False)))
    if not key:
        raise HTTPException(401, "Invalid sandbox API key.")
    session.execute(update(ApiKey).where(ApiKey.id == key.id).values(uses=ApiKey.uses + 1))
    session.commit()
    return session.get(User, key.owner)


class RateLimiter:
    def __init__(self):
        self.events = defaultdict(deque)
        self.lock = Lock()
        self.cleanup = 0

    def allow(self, identity, bucket, limit):
        with self.lock:
            current = monotonic()
            if current > self.cleanup:
                self.events = defaultdict(deque, {key: value for key, value in self.events.items()
                                                  if value[-1] > current - 60})
                self.cleanup = current + 60
            key = identity, bucket
            if key not in self.events and len(self.events) >= 10_000:
                return False
            events = self.events[key]
            while events and events[0] <= current - 60:
                events.popleft()
            if len(events) >= limit:
                return False
            events.append(current)
            return True
