from hashlib import sha256
from secrets import token_urlsafe
import re

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from typing import Annotated, Literal

MAX_ZAT = 2_100_000_000_000_000
SCALE = 100_000_000
Mode = Literal["demo", "testnet"]
Text100 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Money = Annotated[str, StringConstraints(strip_whitespace=True, max_length=17)]


def zatoshi(value: str):
    match = re.fullmatch(r"([0-9]{1,8})(?:\.([0-9]{1,8}))?", value)
    if match:
        amount = int(match[1]) * SCALE + int((match[2] or "").ljust(8, "0"))
        if 0 < amount <= MAX_ZAT:
            return amount
    raise HTTPException(422, detail="Enter a positive ZEC amount with up to eight decimal places.")


def zec(amount: int):
    whole, remainder = divmod(abs(amount), SCALE)
    return ("-" if amount < 0 else "") + f"{whole}.{remainder:08}".rstrip("0").rstrip(".")


def digest(value: str):
    return sha256(value.encode()).hexdigest()


def capability():
    return token_urlsafe(32)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Credentials(Input):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=128)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address.")
        return value.lower()


class InvoiceInput(Input):
    title: str = Field(min_length=1, max_length=120)
    recipient: str = Field(default="Customer", min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    amount: Money
    mode: Mode = "demo"
    hours: int = Field(default=72, ge=1, le=720)
    address: str | None = Field(default=None, max_length=512)
    store_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")


class DemoPayment(Input):
    outcome: Literal["exact", "partial", "over"] = "exact"
    stage: Literal["observe", "confirm"] = "observe"
    key: str = Field(pattern=r"^[a-zA-Z0-9_-]{16,64}$")


class SendInput(Input):
    address: str = Field(min_length=20, max_length=512)
    amount: Money


class DemoSend(Input):
    reference: str = Field(min_length=1, max_length=120)
    amount: Money


class DisclosureInput(Input):
    mode: Mode = "demo"
    fields: list[Literal["received", "paid", "outstanding"]] = Field(min_length=1, max_length=3)
    hours: int = Field(default=24, ge=1, le=168)


class NameInput(Input):
    name: Text100


class ProductInput(NameInput):
    amount: Money


class TemplateInput(ProductInput):
    days: int = Field(default=30, ge=1, le=365)


class Question(Input):
    mode: Mode = "demo"
    question: str = Field(min_length=2, max_length=400)
