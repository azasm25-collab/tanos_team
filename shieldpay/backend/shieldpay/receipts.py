from datetime import datetime, timezone
import io
import os
from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas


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


def render_receipt(invoice, details):
    output = io.BytesIO()
    pdf = canvas.Canvas(output, pagesize=A4)
    pdf.setTitle("ShieldPay receipt")
    headline = "ShieldPay / " + ("Demo receipt" if invoice.mode == "demo" else "Testnet receipt")
    pdf.setFont("Helvetica-Bold", 22)
    pdf.drawString(48, 780, headline)

    created_at = datetime.fromtimestamp(invoice.created, timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    text = pdf.beginText(48, 735)
    text.setFont(TEXT_FONT, 12)
    text.setLeading(19)
    for line in (
        f"Invoice: {invoice.title}", f"Recipient: {invoice.recipient}", f"Invoice ID: {invoice.id}",
        f"Created: {created_at}", f"Requested: {details['amount']} ZEC", f"Received: {details['received']} ZEC",
        f"Status: {details['status']}", "",
        "ShieldPay application receipt. Zcash provides on-chain transaction privacy.",
    ):
        for wrapped in simpleSplit(" ".join(line.split()), TEXT_FONT, 12, 490) or [""]:
            text.textLine(wrapped)
    pdf.drawText(text)
    pdf.showPage()
    pdf.save()
    return output.getvalue()
