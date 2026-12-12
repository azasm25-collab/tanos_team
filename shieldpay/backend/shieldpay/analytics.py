from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select

from .domain import digest, zec
from .invoices import invoice_view, payments_for
from .models import Invoice, LedgerEntry, Payment, now

DAY = 86400


def category(title):
    text = title.casefold()
    for name, words in (("Services", ("design", "consult", "retainer", "studio", "дизайн")),
                        ("Commerce", ("order", "shop", "print", "магазин")),
                        ("Community", ("fund", "donation", "донат"))):
        if any(word in text for word in words):
            return name
    return "Other"


def ledger(session, owner, mode, config):
    invoices = session.scalars(select(Invoice).where(Invoice.owner == owner, Invoice.mode == mode)
                               .order_by(Invoice.created.desc(), Invoice.id.desc())).all()
    grouped = payments_for(session, [invoice.id for invoice in invoices])
    rows = []
    for invoice in invoices:
        for event in grouped[invoice.id]:
            threshold = config.confirmations if mode == "testnet" else 2
            rows.append({"id": event.id, "title": invoice.title, "category": category(invoice.title),
                         "amount": event.amount, "created": event.created,
                         "status": "Confirmed" if event.confirmations >= threshold else "Confirming",
                         "confirmations": event.confirmations, "txid": event.txid})
    if mode == "demo":
        for event in session.scalars(select(LedgerEntry).where(LedgerEntry.owner == owner)):
            rows.append({"id": event.id, "title": event.title, "category": event.category,
                         "amount": event.amount, "created": event.created, "status": "Confirmed",
                         "confirmations": 2, "txid": None})
    rows.sort(key=lambda row: (row["created"], row["id"]), reverse=True)
    return rows, [invoice_view(invoice, grouped[invoice.id], config, private=True) for invoice in invoices]


def overview(rows, invoices, days):
    today = now() // DAY * DAY
    first = today - (days - 1) * DAY
    buckets = defaultdict(lambda: [0, 0])
    received = spent = 0
    for row in rows:
        if row["status"] != "Confirmed" or row["created"] < first:
            continue
        amount = row["amount"]
        if amount > 0:
            received += amount
            buckets[row["created"] // DAY][0] += amount
        else:
            spent -= amount
            buckets[row["created"] // DAY][1] -= amount

    balance = sum(row["amount"] for row in rows if row["status"] == "Confirmed")
    conversions = {code: str((Decimal(zec(balance)) * rate).quantize(Decimal("0.01")))
                   for code, rate in {"USD": Decimal("48"), "EUR": Decimal("44.16"),
                                      "KZT": Decimal("24000")}.items()}
    return {"balance": zec(balance), "received": zec(received), "spent": zec(spent),
            "confirming": sum(invoice["status"] == "Confirming" for invoice in invoices),
            "open": sum(invoice["can_pay"] for invoice in invoices),
            "conversions": conversions,
            "chart": [{"date": datetime.fromtimestamp(day, timezone.utc).date().isoformat(),
                       "income": zec(buckets[day // DAY][0]), "expense": zec(buckets[day // DAY][1])}
                      for day in range(first, today + DAY, DAY)]}


def serialized_rows(rows):
    return [{**row, "amount": zec(row["amount"])} for row in rows]


def seed(session, owner):
    timestamp = now()
    examples = [("Design retainer", "Services", 720_000_000, 1),
                ("Cloud infrastructure", "Operations", -85_000_000, 2),
                ("Brand identity", "Services", 560_000_000, 4),
                ("Print shop order", "Commerce", 340_000_000, 6),
                ("Contractor payout", "Payroll", -205_000_000, 8),
                ("Studio consulting", "Services", 1_180_000_000, 11),
                ("Community fund", "Community", 210_000_000, 14),
                ("Quarterly subscription", "Operations", -240_000_000, 19)]
    session.add_all(LedgerEntry(owner=owner.id, title=title, category=kind, amount=amount,
                                created=timestamp - offset * DAY) for title, kind, amount, offset in examples)
    session.add(Invoice(owner=owner.id, mode="demo", public_id=digest(owner.id + "sample"), title="Studio invoice",
                        recipient="Studio North", amount=250_000_000, expires=timestamp + 3 * DAY))


def answer(question, rows, invoices):
    query = question.casefold()
    today = datetime.now(timezone.utc)
    first = int(today.replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())
    monthly = [row for row in rows if row["status"] == "Confirmed" and row["created"] >= first]
    income = sum(row["amount"] for row in monthly if row["amount"] > 0)
    expense = -sum(row["amount"] for row in monthly if row["amount"] < 0)
    unpaid = [invoice for invoice in invoices if invoice["status"] not in {"Paid", "Overpaid"}]
    if any(word in query for word in ("privacy", "shielded", "private", "приват", "конфиденц")):
        return "A shielded receiver protects on-chain destination and value. The sender's input pool and any transparent outputs affect what other parties can see. Share links reveal the selected information to anyone who holds them."
    if any(word in query for word in ("unpaid", "overdue", "неоплач", "просроч")):
        return "\n".join(f"{invoice['title']} · {invoice['status']} · {invoice['remaining']} ZEC left"
                         for invoice in unpaid[:12]) or "There are no unpaid invoices."
    if any(word in query for word in ("category", "largest", "категори")):
        categories = Counter()
        for row in monthly:
            if row["amount"] < 0:
                categories[row["category"]] -= row["amount"]
        if categories:
            name, total = categories.most_common(1)[0]
            return f"Largest expense category this month: {name}, {zec(total)} ZEC."
        return "No expense categories have activity this month."
    if any(word in query for word in ("forecast", "cash flow", "прогноз")):
        net = sum(row["amount"] for row in rows if row["status"] == "Confirmed" and row["created"] >= now() - 30 * DAY)
        return f"Projected net flow for the next 30 days: {zec(net)} ZEC, using the previous 30-day net flow as a baseline."
    if any(word in query for word in ("anomal", "unusual", "аномал")):
        flagged = [f"{invoice['title']} · {invoice['status']}" for invoice in invoices
                   if invoice["status"] in {"Underpaid", "Overpaid", "Expired"}]
        return ("Review:\n" + "\n".join(flagged[:12]) if flagged
                else "No underpaid, overpaid or expired invoices are currently flagged.")
    if any(word in query for word in ("report", "отчёт", "отчет")):
        return f"Monthly report\nIncome: {zec(income)} ZEC\nExpenses: {zec(expense)} ZEC\nNet flow: {zec(income - expense)} ZEC\nUnpaid invoices: {len(unpaid)}"
    if any(word in query for word in ("income", "earn", "spent", "expense", "доход", "расход")):
        return f"This month: {zec(income)} ZEC received and {zec(expense)} ZEC spent."
    return "Ask about monthly income, unpaid invoices, expense categories, cash-flow forecasts, anomalies or shielded payments."
