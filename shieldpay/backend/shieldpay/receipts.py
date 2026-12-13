from datetime import datetime, timezone
import io
import os
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from .localization import document_amount, document_label


def receipt_font():
    candidates = (
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path(os.getenv("WINDIR", "C:/Windows")) / "Fonts" / "arial.ttf",
    )
    for candidate in candidates:
        if candidate.is_file():
            name = "ShieldPayText"
            pdfmetrics.registerFont(TTFont(name, str(candidate)))
            return name
    return "Helvetica"


TEXT_FONT = receipt_font()


def render_receipt(invoice, details, *, private=True, locale="en"):
    def label(value):
        return document_label(value, locale)

    def line(field, value):
        return f"{label(field)}: {value}"

    output = io.BytesIO()
    pdf = canvas.Canvas(output, pagesize=A4)
    pdf.setTitle(f"ShieldPay {label('receipt')}")
    mode = "Demo" if invoice.mode == "demo" else "Testnet"
    headline = f"ShieldPay / {mode} {label('receipt')}"
    pdf.setFont(TEXT_FONT, 20)
    pdf.drawString(48, 780, headline)

    created_at = datetime.fromtimestamp(invoice.created, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    text = pdf.beginText(48, 735)
    text.setFont(TEXT_FONT, 12)
    text.setLeading(19)
    for line in (
        line("Invoice", invoice.title), line("Recipient", invoice.recipient),
        line("Invoice ID", invoice.id) if private else line("Reference", invoice.public_id[:12]),
        line("Created", created_at),
        line("Requested", f"{document_amount(details['amount'], locale)} ZEC"),
        line("Received", f"{document_amount(details['received'], locale)} ZEC"),
        line("Status", label(details["status"])), "",
        label("ShieldPay application receipt. Zcash provides on-chain transaction privacy."),
    ):
        for wrapped in simpleSplit(" ".join(line.split()), TEXT_FONT, 12, 490) or [""]:
            text.textLine(wrapped)
    pdf.drawText(text)
    pdf.showPage()
    pdf.save()
    return output.getvalue()
