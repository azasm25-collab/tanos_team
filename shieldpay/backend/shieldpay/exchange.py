import asyncio
import json
import re
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_UP
from time import monotonic

import httpx
from cryptography.fernet import InvalidToken
from fastapi import HTTPException

from .domain import MAX_ZAT, SCALE, zec
from .models import now

DEMO_RATES = {"ZEC": "1", "USD": "48", "EUR": "44.16", "KZT": "24000"}
QUOTE_SECONDS = 300


class Exchange:
    def __init__(self, key):
        self.key = key
        self.lock = asyncio.Lock()
        self.snapshot = None
        self.retry_after = 0
        self.history_lock = asyncio.Lock()
        self.history_snapshot = None
        self.history_retry_after = 0

    async def rates(self, mode):
        if mode == "demo":
            return {"rates": DEMO_RATES, "source": "ShieldPay Demo", "updated": None, "status": "demo"}
        async with self.lock:
            if monotonic() >= self.retry_after:
                try:
                    self.snapshot = await self.fetch()
                    self.retry_after = monotonic() + 120
                except (httpx.HTTPError, InvalidOperation, ValueError, KeyError, TypeError, OverflowError):
                    self.retry_after = monotonic() + 30
            if self.snapshot:
                status = "live" if now() - self.snapshot["updated"] <= QUOTE_SECONDS else "stale"
                return {**self.snapshot, "status": status}
        raise HTTPException(503, "Market rates are temporarily unavailable.")

    async def fetch(self):
        headers = {"x-cg-demo-api-key": self.key} if self.key else {}
        async with httpx.AsyncClient(timeout=5) as client:
            prices, tenge = await asyncio.gather(
                client.get("https://api.coingecko.com/api/v3/simple/price", headers=headers,
                           params={"ids": "zcash", "vs_currencies": "usd,eur", "include_last_updated_at": "true"}),
                client.get("https://api.frankfurter.dev/v2/rate/USD/KZT"),
            )
        price = prices.raise_for_status().json(parse_float=Decimal)["zcash"]
        fx = tenge.raise_for_status().json(parse_float=Decimal)
        fx_date = date.fromisoformat(fx["date"])
        timestamp = int(price["last_updated_at"])
        usd, eur, kzt_per_usd = (Decimal(amount) for amount in (price["usd"], price["eur"], fx["rate"]))
        if not all(value.is_finite() and 0 < value < 10**9 for value in (usd, eur, kzt_per_usd)):
            raise ValueError("Invalid rate")
        if timestamp > now() + 60 or not 0 <= (datetime.now(timezone.utc).date() - fx_date).days <= 7:
            raise ValueError("Invalid rate timestamp")
        return {"rates": {"ZEC": "1", "USD": str(usd), "EUR": str(eur), "KZT": str(usd * kzt_per_usd)},
                "source": "CoinGecko + Frankfurter", "updated": timestamp, "kzt_reference_date": fx_date.isoformat()}

    async def history(self, mode):
        if mode == "demo":
            values = (42, 45, 44, 47, 50, 49, 48)
            today = datetime.now(timezone.utc).date()
            return {"source": "ShieldPay Demo", "status": "demo", "points": [
                {"date": (today - timedelta(days=len(values) - index - 1)).isoformat(), "price": price}
                for index, price in enumerate(values)
            ]}
        async with self.history_lock:
            if monotonic() >= self.history_retry_after:
                try:
                    headers = {"x-cg-demo-api-key": self.key} if self.key else {}
                    async with httpx.AsyncClient(timeout=5) as client:
                        result = await client.get("https://api.coingecko.com/api/v3/coins/zcash/market_chart",
                                                  params={"vs_currency": "usd", "days": "7", "interval": "daily"}, headers=headers)
                    values = result.raise_for_status().json()["prices"]
                    points = [{"date": datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat(), "price": price}
                              for ms, price in values if 0 < price < 10**9]
                    if not points or len(points) > 14:
                        raise ValueError("Invalid market history")
                    self.history_snapshot = {"source": "CoinGecko", "points": list({item["date"]: item for item in points}.values()),
                                             "updated": now()}
                    self.history_retry_after = monotonic() + 900
                except (httpx.HTTPError, ValueError, KeyError, TypeError, OverflowError, OSError):
                    self.history_retry_after = monotonic() + 60
            if self.history_snapshot:
                return {**self.history_snapshot, "status": "stale" if now() - self.history_snapshot["updated"] > 900 else "live"}
        raise HTTPException(503, "ZEC price history is temporarily unavailable.")

    async def quote(self, mode, currency, amount, owner, settings):
        if not re.fullmatch(r"[0-9]{1,10}(?:\.[0-9]{1,2})?", amount) or Decimal(amount) <= 0:
            raise HTTPException(422, "Enter a positive fiat amount with up to two decimal places.")
        snapshot = await self.rates(mode)
        if snapshot["status"] == "stale":
            raise HTTPException(503, "A current market rate is required to issue a quote.")
        rate = snapshot["rates"][currency]
        zatoshis = int((Decimal(amount) * SCALE / Decimal(rate)).to_integral_value(rounding=ROUND_UP))
        if not 0 < zatoshis <= MAX_ZAT:
            raise HTTPException(422, "The converted amount is outside the invoice limits.")
        details = {"owner": owner, "mode": mode, "currency": currency, "amount": amount, "zec": zec(zatoshis),
                   "rate": rate, "source": snapshot["source"], "updated": snapshot["updated"],
                   "quote_expires": now() + QUOTE_SECONDS}
        return {**{key: value for key, value in details.items() if key != "owner"},
                "quote_token": settings.seal(json.dumps(details))}


def validate_quote(token, owner, mode, amount, settings):
    try:
        if not token.startswith("enc:v1:"):
            raise ValueError("Invalid quote")
        quote = json.loads(settings.unseal(token))
        if quote["owner"] != owner or quote["mode"] != mode or quote["zec"] != amount or quote["quote_expires"] <= now():
            raise ValueError("Invalid quote")
    except (InvalidToken, ValueError, KeyError, TypeError):
        raise HTTPException(422, "The quote is invalid or has expired. Request a new quote.") from None
    return {key: value for key, value in quote.items() if key not in {"owner", "mode"}}
