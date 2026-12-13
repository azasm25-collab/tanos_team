from collections import Counter, defaultdict
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select

from .domain import SCALE, digest, zec
from .invoices import invoice_view, payments_for
from .models import Invoice, InvoiceEvent, LedgerEntry, Payment, Product, Store, Template, now

DAY = 86400


def category(title):
    text = title.casefold()
    for name, words in (("Services", ("design", "consult", "retainer", "studio", "дизайн")),
                        ("Commerce", ("order", "shop", "print", "магазин")),
                        ("Community", ("fund", "donation", "донат"))):
        if any(word in text for word in words):
            return name
    return "Other"


def ledger(session, owner, mode, config, *, pos_only=False):
    query = select(Invoice).where(Invoice.owner == owner, Invoice.mode == mode)
    if pos_only:
        query = query.where(Invoice.pos.is_(True))
    invoices = session.scalars(query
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
    if mode == "demo" and not pos_only:
        for event in session.scalars(select(LedgerEntry).where(LedgerEntry.owner == owner)):
            rows.append({"id": event.id, "title": event.title, "category": event.category,
                         "amount": event.amount, "created": event.created, "status": "Confirmed",
                         "confirmations": 2, "txid": None})
    rows.sort(key=lambda row: (row["created"], row["id"]), reverse=True)
    return rows, [invoice_view(invoice, grouped[invoice.id], config, private=True) for invoice in invoices]


def overview(rows, invoices, days, start=None, end=None, hourly=False):
    current = now()
    today = current // DAY * DAY
    first = start if start is not None else (current + 1 - DAY if hourly else today - (days - 1) * DAY)
    end = end if end is not None else (current + 1 if hourly else today + DAY)
    previous = first - (end - first)
    step = 3600 if hourly else DAY
    buckets = defaultdict(lambda: [0, 0])
    received = spent = 0
    previous_received = previous_spent = 0
    payments = 0
    for row in rows:
        if row["status"] != "Confirmed" or not previous <= row["created"] < end:
            continue
        amount = row["amount"]
        if row["created"] < first:
            previous_received += max(0, amount)
            previous_spent += max(0, -amount)
            continue
        bucket = (row["created"] - first) // step
        if amount > 0:
            received += amount
            payments += 1
            buckets[bucket][0] += amount
        else:
            spent -= amount
            buckets[bucket][1] -= amount

    balance = sum(row["amount"] for row in rows if row["status"] == "Confirmed")
    cohort = [item for item in invoices if first <= item["created"] < end]
    statuses = Counter(item["status"] for item in cohort)
    settled = statuses["Paid"] + statuses["Overpaid"]
    groups = {key: defaultdict(lambda: [0, 0]) for key in ("store_id", "recipient")}
    product_sales = Counter()
    product_names = {}
    for item in cohort:
        for key, totals in groups.items():
            if value := item.get(key):
                totals[value][0] += 1
                totals[value][1] += zatoshi_received(item["received"])
        if item["status"] in {"Paid", "Overpaid"}:
            for product in item["order_items"] or []:
                product_sales[product["id"]] += product["quantity"]
                product_names.setdefault(product["id"], product["name"])

    def change(value, baseline):
        return round((value - baseline) * 100 / baseline, 1) if baseline else None

    conversions = {code: str((Decimal(zec(balance)) * rate).quantize(Decimal("0.01")))
                   for code, rate in {"USD": Decimal("48"), "EUR": Decimal("44.16"),
                                      "KZT": Decimal("24000")}.items()}
    return {"balance": zec(balance), "received": zec(received), "spent": zec(spent),
            "confirming": sum(invoice["status"] == "Confirming" for invoice in invoices),
            "open": sum(invoice["can_pay"] for invoice in invoices),
            "conversions": conversions,
            "comparison": {"received": change(received, previous_received), "spent": change(spent, previous_spent)},
            "average_payment": zec(round(Decimal(received) / payments)) if payments else None,
            "conversion": round(settled * 100 / len(cohort), 1) if cohort else None,
            "statuses": dict(statuses),
            "forecast": zec(round(Decimal(received) * DAY * 30 / (end - first))),
            "product_sales": [{"id": id, "name": product_names[id], "units": units}
                              for id, units in product_sales.most_common(10)],
            "breakdown": {key: [{"name": name, "count": count, "received": zec(total)}
                                for name, (count, total) in sorted(totals.items(), key=lambda item: -item[1][1])[:10]]
                          for key, totals in groups.items()},
            "chart": [{"date": (datetime.fromtimestamp(day, timezone.utc).isoformat() if hourly else
                                datetime.fromtimestamp(day, timezone.utc).date().isoformat()),
                       "income": zec(buckets[index][0]), "expense": zec(buckets[index][1])}
                      for index, day in enumerate(range(first, end, step))]}


def zatoshi_received(amount):
    return int(Decimal(amount) * SCALE)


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
    session.add_all(LedgerEntry(owner=owner.id, title=title, category=kind,
                                amount=round(Decimal(amount) * (1 + Decimal(month) / 15) / (SCALE // 100)) * (SCALE // 100),
                                created=timestamp - (offset + month * 28) * DAY)
                    for month in range(1, 4) for title, kind, amount, offset in examples)
    session.add(Invoice(owner=owner.id, mode="demo", public_id=digest(owner.id + "sample"), title="Studio invoice",
                        recipient="Studio North", amount=250_000_000, expires=timestamp + 3 * DAY))
    stores = [Store(owner=owner.id, name="Northline Studio", description="Design services and print editions.", published=True),
              Store(owner=owner.id, name="Steppe Roastery", description="Coffee and accessories.", published=True)]
    session.add_all(stores)
    session.flush()
    session.add_all([
        Product(store_id=stores[0].id, name="Brand consultation", amount=500_000_000, category="Services"),
        Product(store_id=stores[0].id, name="A3 print edition", amount=65_000_000, category="Prints"),
        Product(store_id=stores[1].id, name="House blend 250 g", amount=24_000_000, category="Coffee"),
        Template(owner=owner.id, name="Studio support", amount=350_000_000, interval=30,
                 next_due=timestamp + 8 * DAY, automatic=True),
    ])
    paid = Invoice(owner=owner.id, store_id=stores[1].id, mode="demo", public_id=digest(owner.id + "sample-paid"),
                   title="Coffee tasting", recipient="Ayan R.", amount=180_000_000,
                   created=timestamp - 3 * DAY, expires=timestamp - DAY)
    past = Invoice(owner=owner.id, store_id=stores[0].id, mode="demo", public_id=digest(owner.id + "sample-expired"),
                   title="Print renewal", recipient="Dana A.", amount=105_000_000,
                   created=timestamp - 6 * DAY, expires=timestamp - 3 * DAY)
    session.add_all([paid, past])
    session.flush()
    session.add_all([Payment(invoice_id=paid.id, event_key="demo-seed-payment", amount=paid.amount,
                             confirmations=2, created=timestamp - 2 * DAY),
                     InvoiceEvent(invoice_id=paid.id, status="Paid", created=timestamp - 2 * DAY)])


def answer(question, rows, invoices, locale="en"):
    def words(en, ru, kk):
        return {"en": en, "ru": ru, "kk": kk}[locale]

    def amount(value):
        text = zec(value)
        return text if locale == "en" else text.replace(".", ",")

    statuses = {
        "Pending": words("Pending", "Ожидает", "Күтілуде"),
        "Confirming": words("Confirming", "Подтверждается", "Расталуда"),
        "Underpaid": words("Underpaid", "Недоплата", "Толық төленбеді"),
        "Overpaid": words("Overpaid", "Переплата", "Артық төленді"),
        "Expired": words("Expired", "Истёк", "Мерзімі өтті"),
    }
    query = question.casefold()
    today = datetime.now(timezone.utc)
    first = int(today.replace(day=1, hour=0, minute=0, second=0, microsecond=0).timestamp())
    monthly = [row for row in rows if row["status"] == "Confirmed" and row["created"] >= first]
    income = sum(row["amount"] for row in monthly if row["amount"] > 0)
    expense = -sum(row["amount"] for row in monthly if row["amount"] < 0)
    unpaid = [invoice for invoice in invoices if invoice["status"] not in {"Paid", "Overpaid", "Cancelled"}]
    if any(word in query for word in ("privacy", "shielded", "private", "приват", "конфиденц", "құпия", "қорғалған")):
        return words(
            "A shielded receiver protects on-chain destination and value. The sender's input pool and any transparent outputs affect what other parties can see. Share links reveal the selected information to anyone who holds them.",
            "Экранированный получатель скрывает адрес и сумму в блокчейне. Видимость зависит также от входов отправителя и прозрачных выходов. Выбранные для отчёта показатели видны всем, у кого есть ссылка.",
            "Қорғалған қабылдаушы блокчейндегі мекенжай мен соманы жасырады. Көрінетін деректерге жіберушінің кірістері мен ашық шығыстары да әсер етеді. Есепке таңдалған ақпарат сілтемесі бар адамға көрінеді.",
        )
    if any(word in query for word in ("unpaid", "overdue", "неоплач", "просроч", "төленбеген", "мерзімі өткен")):
        left = words("left", "осталось", "қалды")
        return "\n".join(f"{invoice['title']} · {statuses.get(invoice['status'], invoice['status'])} · {invoice['remaining']} ZEC {left}"
                         for invoice in unpaid[:12]) or words("There are no unpaid invoices.", "Неоплаченных счетов нет.", "Төленбеген шоттар жоқ.")
    if any(word in query for word in ("category", "largest", "категори", "санат")):
        categories = Counter()
        for row in monthly:
            if row["amount"] < 0:
                categories[row["category"]] -= row["amount"]
        if categories:
            name, total = categories.most_common(1)[0]
            label = words("Largest expense category this month", "Крупнейшая категория расходов за месяц", "Осы айдағы ең көп шығын санаты")
            return f"{label}: {name}, {amount(total)} ZEC."
        return words("No expense categories have activity this month.", "В этом месяце расходов не было.", "Осы айда шығыс болған жоқ.")
    if any(word in query for word in ("forecast", "cash flow", "прогноз", "болжа", "ақша ағыны")):
        net = sum(row["amount"] for row in rows if row["status"] == "Confirmed" and row["created"] >= now() - 30 * DAY)
        return words(
            f"Projected net flow for the next 30 days: {amount(net)} ZEC, using the previous 30-day net flow as a baseline.",
            f"Прогноз чистого потока на 30 дней: {amount(net)} ZEC на основе чистого потока за предыдущие 30 дней.",
            f"Келесі 30 күнге болжамды таза ақша ағыны: {amount(net)} ZEC. Болжам алдыңғы 30 күннің таза ақша ағынына негізделген.",
        )
    if any(word in query for word in ("anomal", "unusual", "аномал", "әдеттен тыс")):
        flagged = [f"{invoice['title']} · {statuses[invoice['status']]}" for invoice in invoices
                   if invoice["status"] in {"Underpaid", "Overpaid", "Expired"}]
        return (words("Review:", "Проверьте:", "Тексеріңіз:") + "\n" + "\n".join(flagged[:12]) if flagged
                else words("No underpaid, overpaid or expired invoices are currently flagged.",
                           "Счетов с недоплатой, переплатой или истёкшим сроком нет.",
                           "Толық төленбеген, артық төленген немесе мерзімі өткен шоттар жоқ."))
    if any(word in query for word in ("report", "отчёт", "отчет", "есебі", "есебін")):
        title = words("Monthly report", "Ежемесячный отчёт", "Айлық есеп")
        labels = (words("Income", "Доходы", "Кіріс"), words("Expenses", "Расходы", "Шығыс"),
                  words("Net flow", "Чистый поток", "Таза ақша ағыны"), words("Unpaid invoices", "Неоплаченные счета", "Төленбеген шоттар"))
        values = (f"{amount(income)} ZEC", f"{amount(expense)} ZEC", f"{amount(income - expense)} ZEC", len(unpaid))
        return "\n".join([title, *(f"{label}: {value}" for label, value in zip(labels, values))])
    if any(word in query for word in ("income", "earn", "spent", "expense", "доход", "расход", "кіріс", "табыс", "шығыс")):
        return words(
            f"This month: {amount(income)} ZEC received and {amount(expense)} ZEC spent.",
            f"В этом месяце получено {amount(income)} ZEC и потрачено {amount(expense)} ZEC.",
            f"Осы айда {amount(income)} ZEC түсті және {amount(expense)} ZEC жұмсалды.",
        )
    return words(
        "Ask about monthly income, unpaid invoices, expense categories, cash-flow forecasts, anomalies or shielded payments.",
        "Спросите о доходе за месяц, неоплаченных счетах, категориях расходов, денежном потоке, отклонениях или экранированных платежах.",
        "Айлық кіріс, төленбеген шоттар, шығыс санаттары, ақша ағынының болжамы, ауытқулар немесе қорғалған төлемдер туралы сұраңыз.",
    )
