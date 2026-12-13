import csv
import io
import re
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from reportlab.pdfgen import canvas

from .localization import document_amount, document_label
from .receipts import TEXT_FONT

HEADER = ("mode", "reference", "category", "amount_zec", "status", "timestamp_utc")


def transaction_cells(mode, rows):
    yield HEADER
    for row in rows:
        yield mode, row["title"], row["category"], row["amount"], row["status"], str(row["created"])


def csv_report(mode, rows):
    output = io.StringIO()
    writer = csv.writer(output)
    for row in transaction_cells(mode, rows):
        safe = ["'" + cell if index in (1, 2) and (cell.lstrip().startswith(("=", "+", "-", "@")) or cell.startswith(("\t", "\r", "\n")))
                else cell for index, cell in enumerate(row)]
        writer.writerow(safe)
    return output.getvalue()


def excel_report(mode, rows):
    output = io.BytesIO()
    base = "http://schemas.openxmlformats.org"
    with ZipFile(output, "w", ZIP_DEFLATED) as workbook:
        workbook.writestr("[Content_Types].xml", f"""<Types xmlns="{base}/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>""")
        workbook.writestr("_rels/.rels", f"""<Relationships xmlns="{base}/package/2006/relationships">
<Relationship Id="rId1" Type="{base}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>""")
        workbook.writestr("xl/_rels/workbook.xml.rels", f"""<Relationships xmlns="{base}/package/2006/relationships">
<Relationship Id="rId1" Type="{base}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>""")
        workbook.writestr("xl/workbook.xml", f"""<workbook xmlns="{base}/spreadsheetml/2006/main"
xmlns:r="{base}/officeDocument/2006/relationships"><sheets><sheet name="Transactions" sheetId="1" r:id="rId1"/></sheets></workbook>""")
        with workbook.open("xl/worksheets/sheet1.xml", "w") as sheet:
            sheet.write(f'<worksheet xmlns="{base}/spreadsheetml/2006/main"><sheetData>'.encode())
            for index, row in enumerate(transaction_cells(mode, rows), 1):
                cells = []
                for column, value in zip("ABCDEF", row):
                    ref = f"{column}{index}"
                    if index > 1 and column in "DF":
                        cells.append(f'<c r="{ref}"><v>{value}</v></c>')
                    else:
                        value = escape(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", value))
                        cells.append(f'<c r="{ref}" t="inlineStr"><is><t xml:space="preserve">{value}</t></is></c>')
                sheet.write((f'<row r="{index}">' + "".join(cells) + "</row>").encode())
            sheet.write(b"</sheetData></worksheet>")
    return output.getvalue()


def pdf_report(mode, summary, locale="en"):
    def label(value):
        return document_label(value, locale)

    def money(value):
        return f"{document_amount(summary[value], locale)} ZEC" if summary[value] else "-"

    output = io.BytesIO()
    pdf = canvas.Canvas(output, pagesize=A4)
    pdf.setTitle(f"ShieldPay {label('financial report')}")
    text = pdf.beginText(48, 780)
    text.setFont(TEXT_FONT, 13)
    text.setLeading(22)
    for line in (
        f"ShieldPay / {'Demo' if mode == 'demo' else 'Testnet'} {label('financial report')}",
        f"{label('UTC period')}: {summary['chart'][0]['date']} - {summary['chart'][-1]['date']}",
        "",
        f"{label('Confirmed income')}: {money('received')}",
        f"{label('Confirmed expenses')}: {money('spent')}" if mode == "demo" else
        label("Outgoing activity is recorded in your external wallet."),
        f"{label('Average confirmed payment')}: {money('average_payment')}",
        f"{label('Projected 30-day revenue')}: {money('forecast')}",
        label("Forecast uses the daily average income during the selected period."),
        "",
        label("Invoice status by creation date"),
        *(f"{label(status)}: {count}" for status, count in sorted(summary["statuses"].items())),
    ):
        for wrapped in simpleSplit(line, TEXT_FONT, 13, 490) or [""]:
            text.textLine(wrapped)
    pdf.drawText(text)
    pdf.showPage()
    pdf.save()
    return output.getvalue()
