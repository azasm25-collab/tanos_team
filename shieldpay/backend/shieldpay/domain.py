from base64 import b64decode
from binascii import Error as Base64Error
from hashlib import sha256
from secrets import token_urlsafe
import re

from fastapi import HTTPException
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints, field_validator
from typing import Annotated, Literal

MAX_ZAT = 2_100_000_000_000_000
SCALE = 100_000_000
Mode = Literal["demo", "testnet"]
Text100 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Money = Annotated[str, StringConstraints(strip_whitespace=True, max_length=17)]


def validate_catalog_image(value):
    try:
        data = b64decode(value.split(",", 1)[1], validate=True)
    except Base64Error:
        raise ValueError("Enter a valid WebP image.") from None
    if len(data) < 16 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError("Enter a valid WebP image.")
    return value


CatalogImage = Annotated[str, StringConstraints(max_length=48_000, pattern=r"^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$"),
                         AfterValidator(validate_catalog_image)]
PromoCode = Annotated[str, StringConstraints(to_upper=True, min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")]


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


class AccountEmail(Input):
    email: str = Field(min_length=3, max_length=254)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", value):
            raise ValueError("Enter a valid email address.")
        return value.lower()


class Credentials(AccountEmail):
    password: str = Field(min_length=10, max_length=128)


class PasswordChange(Input):
    token: str = Field(pattern=r"^[a-zA-Z0-9_-]{43}$")
    password: str = Field(min_length=10, max_length=128)


class LoginInput(Credentials):
    code: str | None = Field(default=None, max_length=64)


class TotpStart(Input):
    password: str = Field(min_length=10, max_length=128)


class TotpDisable(TotpStart):
    code: str = Field(min_length=6, max_length=64)


class TotpConfirm(Input):
    setup: str = Field(min_length=16, max_length=2048)
    code: str = Field(pattern=r"^[0-9]{6}$")


class InvoiceInput(Input):
    title: str = Field(min_length=1, max_length=120)
    recipient: str = Field(default="Customer", min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    amount: Money
    mode: Mode = "demo"
    hours: int = Field(default=72, ge=1, le=720)
    address: str | None = Field(default=None, max_length=512)
    store_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    quote_token: str | None = Field(default=None, max_length=2048)


class QuoteInput(Input):
    mode: Mode
    currency: Literal["USD", "EUR", "KZT"]
    amount: str = Field(max_length=13)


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
    max_views: int | None = Field(default=None, ge=1, le=1000)


class NameInput(Input):
    name: Text100


class ProductInput(NameInput):
    amount: Money


class CatalogProduct(ProductInput):
    category: str = Field(default="", max_length=100)
    image: CatalogImage | None = None
    stock: int | None = Field(default=None, ge=0, le=100_000)


class StorefrontSettings(Input):
    published: bool
    mode: Mode | None = None
    description: str = Field(default="", max_length=500)
    logo: CatalogImage | None = None


class ProductStock(Input):
    stock: int | None = Field(ge=0, le=100_000)


class PromotionInput(Input):
    code: PromoCode
    percent: int = Field(ge=1, le=99)
    active: bool = True


class CartLine(Input):
    product_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    quantity: int = Field(ge=1, le=99)


class StoreOrder(Input):
    mode: Mode | None = None
    lines: list[CartLine] = Field(min_length=1, max_length=30)
    promotion: PromoCode | None = None


class TemplateInput(ProductInput):
    days: int = Field(default=30, ge=1, le=365)
    automatic: bool = False
    remind: bool = False


class ScheduleInput(Input):
    automatic: bool | None = None
    remind: bool | None = None


class Question(Input):
    mode: Mode = "demo"
    question: str = Field(min_length=2, max_length=400)


class AssistantSummary(Input):
    mode: Mode
    locale: Literal["en", "ru", "kk"] = "en"
    consent: Literal[True]
