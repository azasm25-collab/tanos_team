from collections import defaultdict
import json
from time import time_ns

from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from .domain import MAX_ZAT, capability, digest, zatoshi, zec
from .exchange import validate_quote
from .models import Invoice, InvoiceEvent, Payment, Receiver, Store, now
from .wallet import payment_uri
from .webhooks import enqueue


def get_public(session, token):
    invoice = session.scalar(select(Invoice).where(Invoice.public_id == token))
    if not invoice:
        raise HTTPException(404, "Payment link not found.")
    return invoice


def owned(session, model, id, owner):
    item = session.scalar(select(model).where(model.id == id, model.owner == owner))
    if not item:
        raise HTTPException(404, "Item not found.")
    return item


def payments_for(session, invoice_ids):
    grouped = defaultdict(list)
    for offset in range(0, len(invoice_ids), 500):
        batch = invoice_ids[offset:offset + 500]
        for payment in session.scalars(select(Payment).where(Payment.invoice_id.in_(batch), Payment.active.is_(True))):
            grouped[payment.invoice_id].append(payment)
    return grouped


def invoice_view(invoice, payments, config, private=False):
    minconf = config.confirmations if invoice.mode == "testnet" else 2
    settled = sum(payment.amount for payment in payments if payment.confirmations >= minconf)
    pending = sum(payment.amount for payment in payments if payment.confirmations < minconf)
    status = invoice_status(invoice, settled, pending)
    remaining = max(0, invoice.amount - settled - pending)
    can_pay = not invoice.cancelled and invoice.expires > now() and remaining > 0
    view = {
        "title": invoice.title, "mode": invoice.mode, "amount": zec(invoice.amount), "recipient": invoice.recipient,
        "received": zec(settled), "pending": zec(pending), "remaining": zec(remaining), "status": status,
        "expires": invoice.expires, "created": invoice.created, "public_id": invoice.public_id,
        "address": invoice.address,
        "uri": payment_uri(invoice.address, remaining) if invoice.address and can_pay else None,
        "can_pay": can_pay, "confirmations": minconf,
        "fiat_quote": json.loads(invoice.fiat_quote) if invoice.fiat_quote else None,
        "order_items": json.loads(invoice.order_items) if invoice.order_items else None,
        "current_confirmations": min((payment.confirmations for payment in payments if payment.confirmations < minconf),
                                     default=minconf if settled else 0),
    }
    if private:
        view.update(id=invoice.id, description=config.unseal(invoice.description), store_id=invoice.store_id, pos=invoice.pos)
    return view


def invoice_status(invoice, settled, pending):
    return ("Overpaid" if settled > invoice.amount else "Paid" if settled == invoice.amount
            else "Confirming" if pending else "Underpaid" if settled
            else "Cancelled" if invoice.cancelled else "Expired" if invoice.expires <= now() else "Pending")


def track_status(session, invoice, previous, threshold):
    session.flush()
    events = payments_for(session, [invoice.id])[invoice.id]
    status = status_from_payments(invoice, events, threshold)
    if previous != status:
        record_status(session, invoice, status)


def record_status(session, invoice, status):
    event = InvoiceEvent(invoice_id=invoice.id, status=status)
    session.add(event)
    enqueue(session, invoice, event)


def status_from_payments(invoice, events, threshold):
    settled = sum(event.amount for event in events if event.confirmations >= threshold)
    pending = sum(event.amount for event in events if event.confirmations < threshold)
    return invoice_status(invoice, settled, pending)


async def create_invoice(session, owner, data, key, wallet, config, *, pos=False):
    if pos and key:
        key = digest(f"pos:{key}")
    request_hash = digest(data.model_dump_json(exclude={"quote_token"} if data.quote_token is None else None))
    criteria = (Invoice.owner == owner.id, Invoice.request_key == key)
    if key:
        existing = session.scalar(select(Invoice).where(*criteria))
        if existing:
            if existing.request_hash != request_hash:
                raise HTTPException(409, "This idempotency key was already used with different invoice details.")
            return existing
    amount = zatoshi(data.amount)
    terms = validate_quote(data.quote_token, owner.id, data.mode, data.amount, config) if data.quote_token else None
    if data.store_id:
        owned(session, Store, data.store_id, owner.id)
    address, receivers = None, []
    if data.mode == "testnet":
        if owner.role != "member":
            raise HTTPException(403, "Use a registered account for Testnet.")
        if not data.address:
            raise HTTPException(422, "Enter a fresh shielded receiving address tracked by the watch-only wallet.")
        address, _, receivers = await wallet.resolve(data.address, shielded_only=True)
        if await wallet.scan(receivers):
            raise HTTPException(409, "Use a fresh address with no payment history.")
    elif data.address:
        raise HTTPException(422, "Demo invoices use a simulated checkout.")
    created = now()
    invoice = Invoice(owner=owner.id, public_id=capability(), request_key=key, request_hash=request_hash,
                      mode=data.mode, title=data.title, recipient=data.recipient, description=config.seal(data.description),
                      amount=amount, created=created, expires=created + 3600 * data.hours,
                      address=address, store_id=data.store_id, fiat_quote=json.dumps(terms) if terms else None, pos=pos)
    try:
        session.add(invoice)
        session.flush()
        session.add_all(Receiver(address=receiver, invoice_id=invoice.id) for receiver in receivers)
        session.commit()
    except IntegrityError:
        session.rollback()
        existing = session.scalar(select(Invoice).where(*criteria)) if key else None
        if existing and existing.request_hash == request_hash:
            return existing
        raise HTTPException(409, "This address or idempotency key is already in use.") from None
    return invoice


def lock_invoice(session, invoice_id):
    session.execute(update(Invoice).where(Invoice.id == invoice_id).values(created=Invoice.created))
    return session.get(Invoice, invoice_id, populate_existing=True)


def cancel_invoice(session, invoice):
    invoice = lock_invoice(session, invoice.id)
    if not invoice.cancelled:
        if payments_for(session, [invoice.id])[invoice.id]:
            raise HTTPException(409, "An invoice with observed payments cannot be cancelled.")
        invoice.cancelled = True
        record_status(session, invoice, "Cancelled")
    session.commit()


def simulate(session, invoice, action):
    if invoice.mode != "demo":
        raise HTTPException(409, "Simulation is only available for Demo invoices.")
    if invoice.order_items and invoice.store_id:
        session.execute(update(Store).where(Store.id == invoice.store_id).values(published=Store.published))
    invoice = lock_invoice(session, invoice.id)
    events = payments_for(session, [invoice.id])[invoice.id]
    previous = status_from_payments(invoice, events, 2)
    match = next((event for event in events if event.event_key == action.key), None)
    if action.stage == "confirm":
        if not match:
            raise HTTPException(404, "Simulate a payment before confirming it.")
        match.confirmations = 2
    elif not match:
        remaining = invoice.amount - sum(event.amount for event in events)
        if invoice.cancelled or invoice.expires <= now() or remaining <= 0:
            raise HTTPException(409, "This invoice is closed for new payments.")
        if any(event.confirmations < 2 for event in events):
            raise HTTPException(409, "Confirm the existing simulated payment first.")
        amount = {"exact": remaining, "partial": max(1, remaining // 2),
                  "over": remaining + max(1, remaining // 10)}[action.outcome]
        if amount > MAX_ZAT:
            raise HTTPException(422, "The payment would exceed the Zcash supply.")
        session.add(Payment(invoice_id=invoice.id, event_key=action.key, amount=amount, confirmations=0))
    track_status(session, invoice, previous, 2)
    session.commit()


async def reconcile(session, invoice, wallet, threshold=2):
    if invoice.mode != "testnet":
        raise HTTPException(409, "Only Testnet invoices support wallet reconciliation.")
    started = time_ns()
    receivers = session.scalars(select(Receiver.address).where(Receiver.invoice_id == invoice.id)).all()
    await wallet.check_network()
    notes = {note.key: note for note in await wallet.scan(receivers)}
    changed = session.execute(update(Invoice).where(Invoice.id == invoice.id, Invoice.last_scan < started)
                              .values(last_scan=started)).rowcount
    if not changed:
        session.rollback()
        return
    invoice = session.get(Invoice, invoice.id, populate_existing=True)
    previous = status_from_payments(invoice, payments_for(session, [invoice.id])[invoice.id], threshold)
    for event in session.scalars(select(Payment).where(Payment.invoice_id == invoice.id)):
        note = notes.pop(event.event_key, None)
        event.active = note is not None
        if note:
            event.confirmations = note.confirmations
    session.add_all(Payment(invoice_id=invoice.id, event_key=note.key, amount=note.amount,
                            confirmations=note.confirmations, txid=note.txid) for note in notes.values())
    track_status(session, invoice, previous, threshold)
    session.commit()
