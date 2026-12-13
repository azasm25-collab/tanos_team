import asyncio
import base64
import json
import os
import re

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from starlette.concurrency import run_in_threadpool
from sqlalchemy.exc import IntegrityError
from sqlalchemy import func, select, update

from .authentication import db
from .domain import MAX_ZAT, ProductStock, PromotionInput, StorefrontSettings, StoreOrder, capability, digest, zec
from .invoices import owned
from .teams import operations
from .models import Invoice, Payment, Product, Receiver, Store, StoreOrderLine, StorePromotion, User, now

router = APIRouter(tags=["Merchant"])


def product_view(product):
    return {"id": product.id, "name": product.name, "category": product.category, "amount": zec(product.amount)}


def stocked_quantities(session, product_ids):
    has_payment = select(Payment.id).where(Payment.invoice_id == Invoice.id, Payment.active.is_(True)).exists()
    return dict(session.execute(select(StoreOrderLine.product_id, func.sum(StoreOrderLine.quantity)).join(
        Invoice, StoreOrderLine.invoice_id == Invoice.id,
    ).where(StoreOrderLine.product_id.in_(product_ids), Invoice.cancelled.is_(False),
            (Invoice.expires > now()) | has_payment).group_by(StoreOrderLine.product_id)).all())


def published_store(session, store_id):
    store = session.scalar(select(Store).where(Store.id == store_id, Store.published.is_(True)))
    if not store:
        raise HTTPException(404, "Storefront unavailable.")
    return store


def configured_pool(request, owner):
    settings = request.app.state.settings
    if not (owner and owner.role == "member" and settings.testnet_email and owner.email == settings.testnet_email
            and request.app.state.wallet.configured):
        return ()
    addresses = os.getenv("SHIELDPAY_TESTNET_STORE_ADDRESSES", "").split(",")
    return tuple(dict.fromkeys(value.lower() for address in addresses if (
        (value := address.strip()) and (value.islower() or value.isupper())
        and re.fullmatch(r"(utest1|ztestsapling1)[a-z0-9]{13,500}", value.lower())
    )))[:100]


def available_addresses(session, pool):
    if not pool:
        return []
    used = set(session.scalars(select(Invoice.address).where(Invoice.address.in_(pool))))
    return [address for address in pool if address not in used]


@router.patch("/api/stores/{store_id}/publication")
def publication(store_id: str, data: StorefrontSettings, request: Request, user=Depends(operations), session=Depends(db)):
    store = owned(session, Store, store_id, user.id)
    mode = data.mode or store.checkout_mode
    if data.published and mode == "testnet" and not configured_pool(request, user):
        raise HTTPException(503, "Testnet store checkout requires an operator address pool.")
    store.checkout_mode = mode
    store.published = data.published
    store.description = data.description
    if "logo" in data.model_fields_set:
        store.logo = data.logo
    session.commit()
    return {"id": store.id, "published": store.published, "mode": store.checkout_mode}


@router.get("/api/storefront/{store_id}")
def catalog(store_id: str, request: Request, session=Depends(db)):
    store = published_store(session, store_id)
    products = session.scalars(select(Product).where(Product.store_id == store.id).order_by(Product.name, Product.id)).all()
    quantities = stocked_quantities(session, [product.id for product in products if product.stock is not None])
    return {"name": store.name, "description": store.description, "logo": store.logo,
            "mode": store.checkout_mode,
            "checkout_ready": store.checkout_mode == "demo" or bool(available_addresses(
                session, configured_pool(request, session.get(User, store.owner)))),
            "products": [{**product_view(product), "image": product.image,
                                         "available": None if product.stock is None else max(0, product.stock - quantities.get(product.id, 0))}
                                        for product in products]}


@router.get("/api/storefront/{store_id}/logo")
def logo(store_id: str, session=Depends(db)):
    store = published_store(session, store_id)
    if not store.logo:
        raise HTTPException(404, "Store logo unavailable.")
    return Response(base64.b64decode(store.logo.split(",", 1)[1], validate=True), media_type="image/webp")


@router.patch("/api/stores/{store_id}/products/{product_id}/stock")
def set_stock(store_id: str, product_id: str, data: ProductStock, user=Depends(operations), session=Depends(db)):
    session.execute(update(Store).where(Store.id == store_id, Store.owner == user.id).values(published=Store.published))
    owned(session, Store, store_id, user.id)
    product = session.scalar(select(Product).where(Product.store_id == store_id, Product.id == product_id))
    if not product:
        raise HTTPException(404, "Product not found.")
    product.stock = data.stock
    session.commit()
    return {"stock": product.stock}


@router.get("/api/stores/{store_id}/promotions")
def promotions(store_id: str, user=Depends(operations), session=Depends(db)):
    owned(session, Store, store_id, user.id)
    return [{"code": item.code, "percent": item.percent, "active": item.active} for item in session.scalars(
        select(StorePromotion).where(StorePromotion.store_id == store_id).order_by(StorePromotion.code))]


@router.put("/api/stores/{store_id}/promotions")
def save_promotion(store_id: str, data: PromotionInput, user=Depends(operations), session=Depends(db)):
    session.execute(update(Store).where(Store.id == store_id, Store.owner == user.id).values(published=Store.published))
    owned(session, Store, store_id, user.id)
    promo = session.get(StorePromotion, (store_id, data.code))
    if not promo:
        promo = StorePromotion(store_id=store_id, code=data.code)
        session.add(promo)
    promo.percent, promo.active = data.percent, data.active
    session.commit()
    return data


@router.post("/api/storefront/{store_id}/orders", status_code=201)
async def order(store_id: str, data: StoreOrder, request: Request, idempotency_key: str = Header(pattern=r"^[a-zA-Z0-9_-]{16,64}$"),
          session=Depends(db)):
    request_key = digest(f"store-order:{store_id}:{idempotency_key}")
    quantities = {item.product_id: item.quantity for item in data.lines}
    if len(quantities) != len(data.lines):
        raise HTTPException(422, "Each cart item must appear once.")
    request_hash = digest(json.dumps({"lines": quantities, "promotion": data.promotion} if data.promotion else quantities, sort_keys=True))
    order_info, result = await run_in_threadpool(
        plan_order, session, request, store_id, request_key, request_hash, data.mode)
    if result:
        return result
    mode, pool = order_info
    if mode == "demo":
        return await run_in_threadpool(save_order, session, store_id, data, quantities, request_key, request_hash, mode, None, ())
    wallet = request.app.state.wallet
    try:
        async with asyncio.timeout(25):
            for candidate in pool:
                address, _, receivers = await wallet.resolve(candidate, shielded_only=True)
                if await run_in_threadpool(receivers_used, session, receivers) or await wallet.scan(receivers):
                    continue
                result = await run_in_threadpool(save_order, session, store_id, data, quantities, request_key,
                                                 request_hash, mode, address, receivers)
                if result:
                    return result
    except TimeoutError:
        raise HTTPException(503, "Testnet store verification timed out. Retry checkout.") from None
    raise HTTPException(503, "No unused Testnet store address is available.")


def previous_order(session, owner, request_key, request_hash):
    existing = session.scalar(select(Invoice).where(Invoice.owner == owner, Invoice.request_key == request_key))
    if existing:
        if existing.request_hash != request_hash:
            raise HTTPException(409, "This checkout request used different items.")
        return {"public_id": existing.public_id}
    return None


def plan_order(session, request, store_id, request_key, request_hash, expected_mode):
    store = published_store(session, store_id)
    existing = previous_order(session, store.owner, request_key, request_hash)
    mode = store.checkout_mode
    if not existing and expected_mode is not None and expected_mode != mode:
        raise HTTPException(409, "The store payment mode changed. Reload the store.")
    pool = available_addresses(session, configured_pool(request, session.get(User, store.owner))) if mode == "testnet" else ()
    session.rollback()
    return (mode, pool), existing


def receivers_used(session, receivers):
    used = session.scalar(select(Receiver.address).where(Receiver.address.in_(receivers)).limit(1))
    session.rollback()
    return used is not None


def save_order(session, store_id, data, quantities, request_key, request_hash, mode, address, receivers):
    # Serialize stock reservations and retries without awaiting external services inside the transaction.
    session.execute(update(Store).where(Store.id == store_id).values(published=Store.published))
    store = published_store(session, store_id)
    if existing := previous_order(session, store.owner, request_key, request_hash):
        return existing
    if store.checkout_mode != mode:
        raise HTTPException(409, "The store payment mode changed. Reload the store.")
    products = session.scalars(select(Product).where(Product.id.in_(quantities), Product.store_id == store.id)).all()
    if len(products) != len(quantities):
        raise HTTPException(422, "One or more products are unavailable in this storefront.")
    reserved = stocked_quantities(session, [product.id for product in products if product.stock is not None])
    if any(product.stock is not None and quantities[product.id] > product.stock - reserved.get(product.id, 0) for product in products):
        raise HTTPException(409, "One or more items are no longer available in this quantity.")
    total = sum(product.amount * quantities[product.id] for product in products)
    if data.promotion:
        promo = session.get(StorePromotion, (store_id, data.promotion))
        if not promo or not promo.active:
            raise HTTPException(422, "This discount code is unavailable.")
        total = (total * (100 - promo.percent) + 99) // 100
    if not 0 < total <= MAX_ZAT:
        raise HTTPException(422, "The cart total is outside the invoice limits.")
    items = [{**product_view(product), "quantity": quantities[product.id]} for product in products]
    invoice = Invoice(owner=store.owner, store_id=store.id, title=f"{store.name} order",
                      recipient=store.name, mode=mode, address=address, amount=total, expires=now() + 3600, public_id=capability(),
                      order_items=json.dumps(items), request_key=request_key, request_hash=request_hash)
    try:
        session.add(invoice)
        session.flush()
        session.add_all(Receiver(address=receiver, invoice_id=invoice.id) for receiver in receivers)
        session.add_all(StoreOrderLine(invoice_id=invoice.id, product_id=product.id, quantity=quantities[product.id])
                        for product in products)
        session.commit()
    except IntegrityError:
        session.rollback()
        if existing := previous_order(session, store.owner, request_key, request_hash):
            return existing
        if receivers and receivers_used(session, receivers):
            return None
        raise
    return {"public_id": invoice.public_id}
