import asyncio
import hmac
import ipaddress
import json
import os
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import Field
from sqlalchemy import select, update
from starlette.concurrency import run_in_threadpool

from .authentication import db, member
from .domain import Input, capability
from .teams import owner_only
from .models import WebhookDelivery, WebhookEndpoint, now
from .security import lock_user

router = APIRouter(dependencies=[Depends(owner_only)], tags=["Webhooks"])
MAX_ATTEMPTS = 5


class EndpointInput(Input):
    url: str = Field(min_length=8, max_length=500)


def allowed_destination(url):
    # The deployment operator approves complete URLs, including the path.
    allowlist = {value.strip() for value in os.getenv("SHIELDPAY_WEBHOOK_ALLOWLIST", "").split(",") if value.strip()}
    if url not in allowlist or any(char.isspace() or ord(char) < 32 for char in url):
        return False
    try:
        target = urlsplit(url)
        host = target.hostname
        if target.scheme != "https" or target.port not in {None, 443} or not host or "." not in host:
            return False
        if target.username or target.password or target.query or target.fragment or "\\" in url:
            return False
        try:
            return ipaddress.ip_address(host).is_global
        except ValueError:
            return not host.endswith((".local", ".internal", ".localhost"))
    except ValueError:
        return False


def enqueue(session, invoice, event):
    endpoints = session.scalars(select(WebhookEndpoint).where(
        WebhookEndpoint.owner == invoice.owner, WebhookEndpoint.enabled.is_(True),
    )).all()
    if not endpoints:
        return
    session.flush()
    payload = json.dumps({"id": event.id, "type": "invoice.status_changed", "mode": invoice.mode,
                          "invoice_id": invoice.id, "status": event.status, "created": event.created},
                         separators=(",", ":"))
    session.add_all(WebhookDelivery(endpoint_id=endpoint.id, event_id=event.id, payload=payload) for endpoint in endpoints)


@router.get("/api/webhooks")
def endpoints(user=Depends(member), session=Depends(db)):
    return [{"id": item.id, "url": item.url, "enabled": item.enabled} for item in session.scalars(
        select(WebhookEndpoint).where(WebhookEndpoint.owner == user.id).order_by(WebhookEndpoint.id))]


@router.post("/api/webhooks", status_code=201)
def register(data: EndpointInput, request: Request, user=Depends(member), session=Depends(db)):
    if not allowed_destination(data.url):
        raise HTTPException(422, "This HTTPS destination is not enabled in the server allowlist.")
    lock_user(session, user)
    existing = session.scalar(select(WebhookEndpoint).where(WebhookEndpoint.owner == user.id, WebhookEndpoint.url == data.url))
    if existing:
        raise HTTPException(409, "This destination already has a webhook.")
    item = WebhookEndpoint(owner=user.id, url=data.url)
    secret = capability()
    item.secret = request.app.state.settings.seal(secret)
    session.add(item)
    session.commit()
    return {"id": item.id, "secret": secret}


@router.post("/api/webhooks/{endpoint_id}/disable", status_code=204)
def disable(endpoint_id: str, user=Depends(member), session=Depends(db)):
    result = session.execute(update(WebhookEndpoint).where(WebhookEndpoint.id == endpoint_id,
                                                           WebhookEndpoint.owner == user.id).values(enabled=False))
    if not result.rowcount:
        raise HTTPException(404, "Webhook not found.")
    session.commit()


@router.get("/api/webhook-deliveries")
def deliveries(user=Depends(member), session=Depends(db)):
    return [{"id": row.id, "event_id": row.event_id, "url": url, "attempts": row.attempts,
             "delivered": row.delivered, "last_status": row.last_status, "next_attempt": row.next_attempt}
            for row, url in session.execute(select(WebhookDelivery, WebhookEndpoint.url).join(WebhookEndpoint)
                                            .where(WebhookEndpoint.owner == user.id)
                                            .order_by(WebhookDelivery.next_attempt.desc()).limit(50))]


def claim(sessions):
    timestamp = now()
    with sessions() as session:
        candidates = session.execute(select(WebhookDelivery.id, WebhookDelivery.attempts).join(WebhookEndpoint).where(
            WebhookDelivery.delivered.is_(False), WebhookDelivery.attempts < MAX_ATTEMPTS,
            WebhookDelivery.next_attempt <= timestamp, WebhookEndpoint.enabled.is_(True),
        ).order_by(WebhookDelivery.next_attempt).limit(10)).all()
    claimed = []
    for delivery_id, attempts in candidates:
        with sessions() as session:
            acquired = session.execute(update(WebhookDelivery).where(
                WebhookDelivery.id == delivery_id, WebhookDelivery.attempts == attempts,
                WebhookDelivery.next_attempt <= timestamp, WebhookDelivery.delivered.is_(False),
            ).values(next_attempt=timestamp + 90)).rowcount
            if not acquired:
                continue
            row = session.get(WebhookDelivery, delivery_id)
            endpoint = session.get(WebhookEndpoint, row.endpoint_id)
            if endpoint.enabled:
                claimed.append((row, endpoint))
            session.commit()
    return claimed


def finish(sessions, delivery, status):
    with sessions() as session:
        session.execute(update(WebhookDelivery).where(WebhookDelivery.id == delivery.id,
                                                      WebhookDelivery.next_attempt == delivery.next_attempt).values(
            attempts=delivery.attempts + 1, last_status=status, delivered=status is not None and 200 <= status < 300,
            next_attempt=now() + 30 * 2 ** delivery.attempts,
        ))
        session.commit()


async def send_due(sessions, settings, client):
    pending = await run_in_threadpool(claim, sessions)

    async def send(delivery, endpoint):
        status = None
        if allowed_destination(endpoint.url):
            payload = delivery.payload.encode()
            timestamp = str(now())
            signature = hmac.digest(settings.unseal(endpoint.secret).encode(), timestamp.encode() + b"." + payload, "sha256").hex()
            headers = {"Content-Type": "application/json", "ShieldPay-Timestamp": timestamp,
                       "ShieldPay-Signature": f"v1={signature}", "ShieldPay-Event": delivery.event_id}
            try:
                async with asyncio.timeout(8):
                    async with client.stream("POST", endpoint.url, content=payload, headers=headers) as response:
                        status = response.status_code
            except (httpx.HTTPError, TimeoutError):
                pass
        await run_in_threadpool(finish, sessions, delivery, status)

    await asyncio.gather(*(send(delivery, endpoint) for delivery, endpoint in pending))
