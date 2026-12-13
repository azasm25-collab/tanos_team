from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field
from sqlalchemy import select

from .authentication import db, require_mode, viewer
from .domain import Input, Mode
from .invoices import payments_for, status_from_payments
from .models import Invoice, InvoiceEvent, LoginEvent, NotificationRead, Template, now
from .security import lock_user
from .teams import active_workspace

router = APIRouter(tags=["Notifications"])
PAGE_SIZE = 50


class ReadInput(Input):
    mode: Mode = "demo"
    offset: int = Field(default=0, ge=0, le=5000)
    id: str | None = Field(default=None, max_length=64)


def recent(session, owner, actor, mode, threshold, offset, pos_only, schedules):
    query = select(InvoiceEvent, Invoice.title, Invoice.public_id).join(Invoice).where(
        Invoice.owner == owner, Invoice.mode == mode)
    soon_query = select(Invoice).where(Invoice.owner == owner, Invoice.mode == mode,
        Invoice.cancelled.is_(False), Invoice.expires > now(), Invoice.expires <= now() + 3600,
        ~select(InvoiceEvent.id).where(InvoiceEvent.invoice_id == Invoice.id, InvoiceEvent.status == "Expiring").exists())
    if pos_only:
        query = query.where(Invoice.pos.is_(True))
        soon_query = soon_query.where(Invoice.pos.is_(True))
    limit = offset + PAGE_SIZE
    notices = [{"id": f"expiry-{event.invoice_id}" if event.status == "Expiring" else event.id,
                "status": event.status, "title": title, "created": event.created, "public_id": public_id}
               for event, title, public_id in session.execute(query.order_by(
                   InvoiceEvent.created.desc(), InvoiceEvent.id.desc()).limit(limit))]
    soon = session.scalars(soon_query.order_by(Invoice.expires).limit(30)).all()
    if soon:
        grouped = payments_for(session, [item.id for item in soon])
        for invoice in soon:
            if status_from_payments(invoice, grouped[invoice.id], threshold) in {"Pending", "Underpaid", "Confirming"}:
                notices.append({"id": f"expiry-{invoice.id}", "status": "Expiring", "title": invoice.title,
                                "created": invoice.expires - 3600, "public_id": invoice.public_id})
    if schedules:
        for item in session.scalars(select(Template).where(Template.owner == owner, Template.remind.is_(True),
                Template.automatic.is_(False), Template.next_due <= now()).order_by(Template.next_due.desc()).limit(limit)):
            notices.append({"id": f"schedule-{item.id}-{item.next_due}", "status": "Reminder", "title": item.name,
                            "created": item.next_due, "public_id": None})
    for event in session.scalars(select(LoginEvent).where(LoginEvent.owner == actor)
                                 .order_by(LoginEvent.created.desc()).limit(limit)):
        notices.append({"id": f"login-{event.id}", "status": "Sign-in", "title": "", "created": event.created, "public_id": None})
    return sorted(notices, key=lambda item: (item["created"], item["id"]), reverse=True)[offset:limit]


def notices_for(request, mode, offset, user, session):
    settings = request.app.state.settings
    owner, role = active_workspace(request, user, session)
    require_mode(settings, owner, mode)
    notices = recent(session, owner.id, user.id, mode, settings.confirmations if mode == "testnet" else 2,
                     offset, pos_only=role == "cashier", schedules=role in {"owner", "admin"})
    read = set(session.scalars(select(NotificationRead.event_id).where(
        NotificationRead.owner == user.id, NotificationRead.event_id.in_([item["id"] for item in notices]),
    )))
    return [{**item, "read": item["id"] in read} for item in notices]


@router.get("/api/notifications")
def list_notices(request: Request, mode: Mode = "demo", offset: int = Query(0, ge=0, le=5000),
                 user=Depends(viewer), session=Depends(db)):
    return notices_for(request, mode, offset, user, session)


@router.post("/api/notifications/read", status_code=204)
def mark_read(request: Request, data: ReadInput, user=Depends(viewer), session=Depends(db)):
    lock_user(session, user)
    notices = [item for item in notices_for(request, data.mode, data.offset, user, session)
               if data.id is None or item["id"] == data.id]
    if data.id is not None and not notices:
        raise HTTPException(404, "Notification not found.")
    for item in notices:
        if not item["read"]:
            session.add(NotificationRead(owner=user.id, event_id=item["id"]))
    session.commit()
