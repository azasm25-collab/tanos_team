import asyncio
import json
import re
from datetime import datetime, timezone
import httpx

from .analytics import overview, answer
from .domain import zec


def month_start(year, month):
    return int(datetime(year, month, 1, tzinfo=timezone.utc).timestamp())


def local_answer(question, rows, invoices, locale="en"):
    query = question.casefold()
    result = {"engine": "local_rules"}
    if re.search(r"\b(?:create|prepare|draft|создай|выстави|подготовь|жаса|дайында)\b", query):
        request = re.search(r"([0-9]+(?:[ \u00a0\u202f][0-9]{3})*(?:[.,][0-9]{1,8})?)\s*"
                            r"(kzt|тенге|теңге|₸|usd|доллар\w*|\$|eur|евро|€|zec)(?!\w)", query)
        if request:
            amount, unit = request.groups()
            currency = {"₸": "KZT", "$": "USD", "€": "EUR", "тенге": "KZT", "теңге": "KZT", "евро": "EUR"}.get(unit, unit.upper())
            if currency.startswith("ДОЛЛАР"):
                currency = "USD"
            result["draft"] = {"amount": re.sub(r"\s", "", amount).replace(",", "."), "currency": currency}
            result["answer"] = f"{result['draft']['amount']} {currency}"
            return result
    current = datetime.now(timezone.utc)
    if any(word in query for word in ("quarter", "квартал", "тоқсан")):
        month = ((current.month - 1) // 3) * 3 + 1
        end = month_start(current.year, month)
        start = month_start(current.year if month > 3 else current.year - 1, month - 3 if month > 3 else 10)
        summary = overview(rows, invoices, 90, start, end)
        result["report"] = {"start": summary["chart"][0]["date"], "end": summary["chart"][-1]["date"],
                            "income": summary["received"], "expenses": summary["spent"]}
        return {**result, "answer": ""}
    if any(word in query for word in ("compare", "салыстыр", "decline", "decrease", "сравни", "снизил", "паден")):
        end = int(current.timestamp()) + 1
        start = month_start(current.year, current.month)
        duration = end - start
        income = sum(row["amount"] for row in rows if start <= row["created"] < end and
                     row["status"] == "Confirmed" and row["amount"] > 0)
        prior = sum(row["amount"] for row in rows if start - duration <= row["created"] < start and
                    row["status"] == "Confirmed" and row["amount"] > 0)
        result["comparison"] = {"current": zec(income), "previous": zec(prior),
                                "change": round((income - prior) * 100 / prior, 1) if prior else None}
        return {**result, "answer": ""}
    if any(word in query for word in ("chart", "graph", "график", "диаграмма")):
        return {**result, "answer": "", "series": overview(rows, invoices, 30)["chart"]}
    return {**result, "answer": answer(question, rows, invoices, locale)}


async def explain_totals(key, model, facts, locale):
    language = {"en": "English", "ru": "Russian", "kk": "Kazakh"}[locale]
    async with asyncio.timeout(12):
        async with httpx.AsyncClient(timeout=8, follow_redirects=False) as client:
            response = await client.post("https://api.openai.com/v1/responses", headers={"Authorization": f"Bearer {key}"},
                                         json={"model": model, "store": False, "max_output_tokens": 600,
                                               "instructions": f"Write in {language}. Explain these ShieldPay totals in plain language. "
                                                               "Use only the supplied figures. Avoid explanations about causes, predictions, and advice.",
                                               "input": json.dumps(facts)})
    result = response.raise_for_status().json()
    return "\n".join(content["text"] for item in result["output"] if item["type"] == "message"
                     for content in item["content"] if content["type"] == "output_text").strip()
