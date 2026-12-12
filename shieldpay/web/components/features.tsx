"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, ExternalLink, KeyRound, Lock, Plus, ShieldCheck, TriangleAlert } from "lucide-react";
import { api, copy, date, type Mode, type Translate } from "@/lib/api";
import { Brand, Empty, Qr } from "./shared";
import { Button, buttonClass } from "./ui/button";

type Notify = (message: string, error?: boolean) => void;
type Feature = { t: Translate; mode: Mode; notify: Notify };
export type Prefill = { title?: string; amount?: string; store_id?: string };

function useList<T>(path: string, notify: Notify) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try { setItems(await api<T[]>(path)); } catch (error) { notify((error as Error).message, true); }
    finally { setLoading(false); }
  }, [path, notify]);
  useEffect(() => { void refresh(); }, [refresh]);
  return { items, loading, refresh };
}

function copyWithFeedback(text: string, t: Translate, notify: Notify) {
  return copy(text).then(() => notify(t("Copied to clipboard", "Скопировано")), e => notify(e.message, true));
}

export function Privacy({ t, mode, notify }: Feature) {
  const {items, loading, refresh} = useList<{ id: string; revoked: boolean; expires: number; fields: string[]; views: number }>("disclosures", notify);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState<{ id: string; times: number[] }>();
  return <>
    <div className="split-grid">
      <section className="surface form-card"><span className="icon-box gold"><ShieldCheck size={22}/></span>
        <h2>{t("What the network can see", "Что видно в сети")}</h2>
        <div className="explain-list">
          <div><strong>{t("Shielded destination", "Защищённый получатель")}</strong><p>{t("Zcash shields the destination and the value of the shielded output. The sender’s input pool still matters.", "Zcash скрывает получателя и сумму защищённого выхода. Пул входов отправителя тоже влияет на приватность.")}</p></div>
          <div><strong>{t("Transparent receiver", "Прозрачный получатель")}</strong><p>{t("Transparent addresses and output amounts appear on-chain. A Unified Address may include a transparent receiver.", "Прозрачные адреса и суммы выходов видны в блокчейне. Unified Address может содержать прозрачный получатель.")}</p></div>
          <div><strong>{t("Application data", "Данные приложения")}</strong><p>{t("Checkout links disclose the title, recipient, amount and status. PDF receipts and reports are application records.", "Ссылка на оплату раскрывает название, получателя, сумму и статус. PDF и отчёты создаёт приложение.")}</p></div>
        </div>
      </section>
      <section className="surface form-card"><span className="icon-box gold"><Lock size={20}/></span>
        <h2>{t("Selective disclosure", "Выборочное раскрытие")}</h2>
        <p>{t("Anyone with the link can see this snapshot until it expires or you revoke it.", "Любой обладатель ссылки увидит snapshot до её истечения или отзыва.")}</p>
        <form onSubmit={async e => {
          e.preventDefault(); const data = new FormData(e.currentTarget);
          const fields = data.getAll("field");
          if (!fields.length) return notify(t("Select at least one metric.", "Выберите хотя бы один показатель."), true);
          setBusy(true);
          try {
            const result = await api<{ token: string }>("disclosures", { mode, fields, hours: Number(data.get("hours")) });
            setLink(`${window.location.origin}/report/${result.token}`); await refresh();
            notify(t("Temporary report created", "Временный отчёт создан"));
          } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
        }}>
          <label className="checkbox"><input type="checkbox" name="field" value="received" defaultChecked/>{t("Total received (ZEC)", "Всего получено (ZEC)")}</label>
          <label className="checkbox"><input type="checkbox" name="field" value="paid"/>{t("Paid invoice count", "Количество оплаченных счетов")}</label>
          <label className="checkbox"><input type="checkbox" name="field" value="outstanding"/>{t("Unsettled invoice count", "Количество неоплаченных счетов")}</label>
          <label>{t("Valid for", "Срок действия")}<select name="hours" defaultValue="24"><option value="1">{t("1 hour", "1 час")}</option><option value="24">{t("24 hours", "24 часа")}</option><option value="168">{t("7 days", "7 дней")}</option></select></label>
          <Button variant="solid" type="submit" disabled={busy}>{t("Create disclosure link", "Создать ссылку")}</Button>
        </form>
        {link && <div className="revealed"><input aria-label={t("Disclosure URL", "Ссылка на отчёт")} readOnly value={link}/><Button onClick={() => copyWithFeedback(link, t, notify)} aria-label={t("Copy disclosure URL", "Копировать ссылку")}><Copy size={15}/></Button><a href={link} className={buttonClass()} aria-label={t("Open disclosure", "Открыть отчёт")}><ExternalLink size={15}/></a></div>}
      </section>
    </div>
    <section className="surface form-card"><h2>{t("Shared reports and access log", "Отчёты и журнал доступа")}</h2>
      {loading ? <div className="skeleton" style={{height:70}}/> : items.length === 0 ? <Empty title={t("No shared reports yet", "Отчёты ещё не публиковались")}/> : <div className="list">
        {items.map(item => <div key={item.id} className="list-row"><div><strong>{item.fields.map(field => reportField(field, t)).join(" · ")}</strong>
          <p>{item.revoked ? t("Revoked", "Отозван") : date(item.expires)} · {item.views} {t("views", "просмотров")}</p>
          {access?.id === item.id && <p>{access.times.length ? access.times.map(time => new Date(time * 1000).toLocaleString()).join(" · ") : t("No views recorded", "Просмотров пока нет")}</p>}</div>
          <div className="action-row"><Button onClick={async () => {
            try { setAccess({ id: item.id, times: await api(`disclosures/${item.id}/access`) }); }
            catch (error) { notify((error as Error).message, true); }
          }}>{t("Access log", "Журнал")}</Button>
          {!item.revoked && <Button onClick={async () => {
            try { await api(`disclosures/${item.id}/revoke`, {}); setLink(""); await refresh(); notify(t("Link revoked", "Ссылка отозвана")); }
            catch (error) { notify((error as Error).message, true); }
          }}>{t("Revoke", "Отозвать")}</Button>}</div></div>)}</div>}
    </section>
  </>;
}

function reportField(field: string, t: Translate) {
  return ({received: t("Total received (ZEC)", "Всего получено (ZEC)"), paid: t("Paid invoices", "Оплаченные счета"),
    outstanding: t("Unsettled invoices", "Неоплаченные счета")} as Record<string, string>)[field] ?? field;
}

export function Report({ token, t }: { token: string; t: Translate }) {
  const [data, setData] = useState<{ mode: Mode; expires: number; values: Record<string, string> }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = { active: true };
    api<typeof data>(`reports/${token}`).then(result => { if (controller.active) setData(result); }, failure => { if (controller.active) setError(failure.message); });
    return () => { controller.active = false; };
  }, [token]);
  return <main className="public-page"><Link href="/"><Brand/></Link><section className="surface public-card">
    <span className="icon-box gold"><Lock size={20}/></span><h1>{t("Shared financial report", "Финансовый отчёт")}</h1>
    {error ? <p role="alert" className="error">{error}</p> : data ? <><p>{data.mode === "demo" ? "Demo" : "Testnet"} · {t("Expires", "Действует до")} {date(data.expires)}</p>
      <dl className="checkout-details">{Object.entries(data.values).map(([field, value]) => <div key={field}><dt>{reportField(field, t)}</dt><dd>{value}</dd></div>)}</dl>
      <p>{t("Snapshot issued by ShieldPay.", "Снимок данных выпущен ShieldPay.")}</p></> : <div className="skeleton" style={{height:120}}/>}
  </section></main>;
}

export function Send({ t, mode, notify, updated }: Feature & { updated: () => Promise<void> }) {
  const [result, setResult] = useState<{ uri: string; privacy: string }>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{ body: string; key: string }>();
  if (mode === "demo") return <section className="surface form-card max-form">
    <h2>{t("Simulate an outgoing payment", "Симуляция исходящего платежа")}</h2>
    <p className="callout">{t("This updates your Demo balance. No funds are transferred.", "Изменится только демо-баланс. Средства не переводятся.")}</p>
    <form onSubmit={async e => {
      e.preventDefault(); const form = e.currentTarget; const fields = new FormData(form);
      const body = { reference: fields.get("reference"), amount: fields.get("amount") };
      const serialized = JSON.stringify(body);
      const key = attempt?.body === serialized ? attempt.key : crypto.randomUUID();
      setAttempt({body:serialized, key}); setBusy(true);
      try {
        await api("wallet/demo-send", body, {"Idempotency-Key": key});
        setAttempt(undefined); form.reset(); await updated();
        notify(t("Demo transfer recorded", "Демо-перевод записан"));
      } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
    }}>
      <label>{t("Transfer reference", "Назначение перевода")}<input name="reference" required maxLength={120}/></label>
      <label>{t("Amount (ZEC)", "Сумма (ZEC)")}<input name="amount" required inputMode="decimal" placeholder="0.00"/></label>
      <Button variant="solid" type="submit" disabled={busy}>{t("Record Demo transfer", "Записать демо-перевод")}</Button>
    </form>
    <Link className="text-link" href="/app/transactions">{t("Transaction history", "История операций")}</Link>
  </section>;
  return <section className="surface form-card max-form"><h2>{t("Prepare wallet payment", "Подготовить перевод")}</h2><p>{t("Validate a destination and open the request in your Testnet wallet.", "Проверьте адрес и откройте запрос в Testnet-кошельке.")}</p>
    <form onChange={() => setResult(undefined)} onSubmit={async e => {
      e.preventDefault(); const data = new FormData(e.currentTarget); setBusy(true); setResult(undefined);
      try { setResult(await api("wallet/payment-request", { address: data.get("address"), amount: data.get("amount") })); }
      catch (failure) { notify((failure as Error).message, true); } finally { setBusy(false); }
    }}><label>{t("Recipient address", "Адрес получателя")}<input name="address" required minLength={20} maxLength={512} autoComplete="off" disabled={busy}/></label>
      <label>{t("Amount (ZEC)", "Сумма (ZEC)")}<input name="amount" required inputMode="decimal" placeholder="0.00" disabled={busy}/></label>
      <Button variant="solid" type="submit" disabled={busy}>{busy ? t("Validating…", "Проверяем…") : t("Validate payment", "Проверить перевод")}</Button></form>
    {result && <div className="checkout-controls">{result.privacy !== "shielded" && <p className="callout"><TriangleAlert size={19}/>{t("Transparent outputs expose the recipient and amount on-chain.", "Прозрачные выходы раскрывают адрес получателя и сумму в блокчейне.")}</p>}
      <p>{t("Review the network fee and approve in your wallet.", "Проверьте комиссию и подтвердите операцию в кошельке.")}</p><Qr value={result.uri} label={t("Wallet payment QR", "QR-код для кошелька")}/><a className={buttonClass("solid")} href={result.uri}>{t("Open wallet", "Открыть кошелёк")} <ArrowUpRight size={16}/></a></div>}
  </section>;
}

export function Assistant({ t, mode, notify }: Feature) {
  const [text, setText] = useState("");
  const [history, setHistory] = useState<{ question: string; answer: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const examples = [
    t("How much did I earn this month?", "Какой доход за месяц?"), t("Show my unpaid invoices.", "Покажи неоплаченные счета."),
    t("Which expense category is the largest?", "Какая категория расходов самая большая?"),
    t("Generate a monthly financial report.", "Сформируй месячный отчёт."),
    t("Forecast cash flow", "Сделай прогноз"), t("Show anomalies", "Покажи аномалии"),
  ];
  const ask = async (question: string) => {
    if (busy || question.trim().length < 2) return;
    setBusy(true);
    try { const result = await api<{ answer: string }>("assistant", {mode, question}); setHistory(previous => [...previous, {question, answer: result.answer}]); setText(""); }
    catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
  };
  return <section className="surface form-card"><h2>{t("Ask about your workspace", "Задайте вопрос о своих финансах")}</h2>
    <p>{t("The local assistant uses workspace records and rule-based analysis.", "Локальный помощник анализирует данные пространства по заданным правилам.")}</p>
    <div className="action-row">{examples.map(example => <Button key={example} onClick={() => ask(example)} disabled={busy}>{example}</Button>)}</div>
    <div className="chat" aria-live="polite">{history.map((row, index) => <div key={index}><strong>{row.question}</strong><p>{row.answer}</p></div>)}</div>
    <form onSubmit={e => {e.preventDefault(); void ask(text);}}><label>{t("Your question", "Ваш вопрос")}<input value={text} onChange={e => setText(e.target.value)} minLength={2} maxLength={400} required/></label>
      <Button type="submit" variant="solid" disabled={busy}>{busy ? t("Analyzing…", "Анализируем…") : t("Ask assistant", "Спросить")}</Button></form>
  </section>;
}

export function Merchant({ t, mode, notify, prefill }: Feature & { prefill: (value: Prefill) => void }) {
  const {items, loading, refresh} = useList<{ id: string; name: string; sales: number; products: { id: string; name: string; amount: string }[] }>(`stores?mode=${mode}`, notify);
  const submit = async (event: FormEvent<HTMLFormElement>, store?: string) => {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    try {
      await api(store ? `stores/${store}/products` : "stores", store ? { name: data.get("name"), amount: data.get("amount") } : { name: data.get("name") });
      form.reset(); await refresh(); notify(t("Saved", "Сохранено"));
    } catch (error) { notify((error as Error).message, true); }
  };
  return <>
    <section className="surface form-card"><h2>{t("Create a store", "Создать магазин")}</h2>
      <form className="inline-form" onSubmit={e => submit(e)}><label>{t("Store name", "Название магазина")}<input name="name" maxLength={100} required/></label>
        <Button variant="solid" type="submit"><Plus size={16}/> {t("Add store", "Добавить магазин")}</Button></form></section>
    {loading ? <div className="skeleton" style={{height:100}}/> : !items.length ? <Empty title={t("No stores yet", "Магазинов пока нет")}/> : items.map(store => <section key={store.id} className="surface form-card">
      <div className="panel-heading"><div><h2>{store.name}</h2><p>{store.sales} {t("settled orders", "оплаченных заказов")}</p></div><Button onClick={() => prefill({store_id: store.id})}>{t("New order", "Новый заказ")}</Button></div>
      <form className="inline-form" onSubmit={e => submit(e, store.id)}><label>{t("Product or service", "Товар или услуга")}<input name="name" maxLength={100} required/></label>
        <label>{t("Price (ZEC)", "Цена (ZEC)")}<input name="amount" required inputMode="decimal"/></label><Button type="submit">{t("Add to catalog", "Добавить в каталог")}</Button></form>
      {store.products.map(product => <div key={product.id} className="list-row"><strong>{product.name} · {product.amount} ZEC</strong>
        <Button onClick={() => prefill({title: product.name, amount: product.amount, store_id: store.id})}>{t("Create checkout", "Создать оплату")} <ArrowUpRight size={15}/></Button></div>)}
    </section>)}
  </>;
}

export function Automation({ t, mode, notify, prefill, updated }: Feature & { prefill: (value: Prefill) => void; updated: () => Promise<void> }) {
  const {items, refresh} = useList<{ id: string; name: string; amount: string; days: number; next_due: number }>("templates", notify);
  return <>
    <section className="surface form-card"><h2>{t("Recurring invoice template", "Шаблон регулярного счёта")}</h2>
      <form className="inline-form" onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget; const data = new FormData(form);
        try { await api("templates", {name: data.get("name"), amount: data.get("amount"), days: Number(data.get("days"))}); form.reset(); await refresh(); notify(t("Template saved", "Шаблон сохранён")); }
        catch (error) { notify((error as Error).message, true); }
      }}><label>{t("Template title", "Название шаблона")}<input name="name" maxLength={100} required/></label>
        <label>{t("Amount (ZEC)", "Сумма (ZEC)")}<input name="amount" inputMode="decimal" required/></label>
        <label>{t("Repeat every (days)", "Интервал (дни)")}<input type="number" name="days" min="1" max="365" defaultValue="30" required/></label>
        <Button type="submit" variant="solid">{t("Save template", "Сохранить")}</Button></form>
      <div className="list">{items.map(item => <div key={item.id} className="list-row"><div><strong>{item.name} · {item.amount} ZEC</strong>
        <p>{item.next_due <= Date.now()/1000 ? t("Reminder due", "Пора выставить счёт") : date(item.next_due)}</p></div>
        <div className="action-row"><Button onClick={() => prefill({title:item.name, amount:item.amount})}>{t("Prepare invoice", "Подготовить счёт")}</Button>
          <Button onClick={() => api(`templates/${item.id}/advance`, {}).then(refresh).catch(e => notify(e.message, true))}>{t("Reschedule", "Перенести")}</Button>
          <Button onClick={() => api(`templates/${item.id}`, undefined, {}, "DELETE").then(refresh).catch(e => notify(e.message, true))}>{t("Delete", "Удалить")}</Button></div></div>)}</div>
    </section>
    {mode === "demo" && <section className="surface form-card"><h2>{t("Batch Demo invoices", "Пакет демо-счетов")}</h2>
      <p>{t("Enter one invoice per line using title, amount in ZEC.", "Один счёт на строку в формате название, сумма ZEC.")}</p>
      <form onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget; const data = new FormData(form);
        const batch = String(data.get("invoices")).split(/\r?\n/).filter(line => line.trim()).map(line => {
          const comma = line.lastIndexOf(",");
          return {title: comma < 0 ? "" : line.slice(0, comma).trim(), amount: line.slice(comma + 1).trim()};
        });
        try { await api("invoices/batch", batch); form.reset(); await updated(); notify(t("Batch created", "Пакет создан")); }
        catch (error) { notify((error as Error).message, true); }
      }}><label>{t("Invoice rows", "Строки счетов")}<textarea name="invoices" required rows={4} maxLength={6000} placeholder={"Design work, 2.5\nPrint order, 1.2"}/></label><Button type="submit" variant="solid">{t("Create batch", "Создать пакет")}</Button></form></section>}
  </>;
}

export function Developer({ t, notify, checkout }: Feature & { checkout?: string }) {
  const {items, refresh} = useList<{ id: string; name: string; uses: number; revoked: boolean }>("keys", notify);
  const [key, setKey] = useState("");
  const [language, setLanguage] = useState("js");
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const endpoint = origin + "/api/sandbox/invoices";
  const code = language === "js" ?
    `const response = await fetch("${endpoint}", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + process.env.SHIELDPAY_KEY,
    "Idempotency-Key": crypto.randomUUID(),
    "Content-Type": "application/json"
  },
  body: JSON.stringify({ title: "Website order", amount: "1.25" })
});
console.log(await response.json());` :
    `import os, uuid, requests

response = requests.post("${endpoint}",
    headers={"Authorization": "Bearer " + os.environ["SHIELDPAY_KEY"],
             "Idempotency-Key": str(uuid.uuid4())},
    json={"title": "Website order", "amount": "1.25"}, timeout=10)
response.raise_for_status()
print(response.json())`;
  const embed = `<a href="${origin}/checkout/${checkout || "YOUR_PUBLIC_ID"}" rel="noreferrer">Pay with Zcash</a>`;
  return <>
    <section className="surface form-card"><div className="panel-heading"><div><h2>{t("Sandbox API keys", "Ключи Sandbox API")}</h2><p>{t("Keys create Demo invoices and are shown once.", "Ключи создают демо-счета и показываются один раз.")}</p></div><a className={buttonClass()} href="/api/docs" target="_blank" rel="noreferrer">OpenAPI <ExternalLink size={15}/></a></div>
      <form className="inline-form" onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget;
        try { const result = await api<{key: string}>("keys", {name: new FormData(form).get("name")}); setKey(result.key); form.reset(); await refresh(); notify(t("Sandbox key created", "Ключ создан")); }
        catch (error) { notify((error as Error).message, true); }
      }}><label>{t("Key name", "Название ключа")}<input name="name" maxLength={100} required/></label><Button type="submit" variant="solid"><KeyRound size={16}/>{t("Create key", "Создать ключ")}</Button></form>
      {key && <div className="revealed"><input readOnly value={key} aria-label="Sandbox API key"/><Button onClick={() => copyWithFeedback(key, t, notify)}><Copy size={15}/>{t("Copy", "Копировать")}</Button></div>}
      {items.map(item => <div className="list-row" key={item.id}><strong>{item.name} · {item.uses} {t("requests", "запросов")}</strong>
        {item.revoked ? <span className="muted">{t("Revoked", "Отозван")}</span> : <Button onClick={() => api(`keys/${item.id}/revoke`, {}).then(() => { setKey(""); return refresh(); }).catch(e => notify(e.message, true))}>{t("Revoke", "Отозвать")}</Button>}</div>)}
    </section>
    <section className="surface form-card"><div className="panel-heading"><h2>{t("Server integration", "Серверная интеграция")}</h2><select aria-label="Code language" value={language} onChange={e => setLanguage(e.target.value)}><option value="js">JavaScript</option><option value="py">Python</option></select></div>
      <pre>{code}</pre><Button onClick={() => copyWithFeedback(code, t, notify)}><Copy size={15}/>{t("Copy example", "Копировать пример")}</Button>
      <h2>{t("Embed a checkout link", "Вставка ссылки оплаты")}</h2><pre>{embed}</pre><Button onClick={() => copyWithFeedback(embed, t, notify)}><Check size={15}/>{t("Copy HTML", "Копировать HTML")}</Button>
    </section>
  </>;
}
