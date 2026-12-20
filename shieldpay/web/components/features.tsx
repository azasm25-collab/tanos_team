"use client";

import { interfaceLocale } from "@/lib/locale";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, ExternalLink, KeyRound, Lock, Plus, ShieldCheck, TriangleAlert } from "lucide-react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, copy, date, type Invoice, type Mode, type Translate } from "@/lib/api";
import { catalogImage } from "@/lib/catalog-image";
import type { Locale } from "@/lib/locale";
import { Brand, Empty, ReportButton, Qr } from "./shared";
import { Button, buttonClass } from "./ui/button";
import { Webhooks } from "./webhooks";

type Notify = (message: string, error?: boolean) => void;
type Feature = { t: Translate; mode: Mode; notify: Notify };
export type Prefill = { title?: string; amount?: string; currency?: string; store_id?: string; recipient?: string; description?: string };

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
  const {items, loading, refresh} = useList<{ id: string; revoked: boolean; expires: number; fields: string[]; views: number; max_views: number | null }>("disclosures", notify);
  const [score, setScore] = useState<{score: number; checks: Record<string, {points: number; max: number; observed: number | string}>}>();
  const [preview, setPreview] = useState<Record<string, string | number>>();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [access, setAccess] = useState<{ id: string; times: number[] }>();
  useEffect(() => {
    let alive = true;
    api<NonNullable<typeof score>>("privacy/score").then(value => { if (alive) setScore(value); },
      error => { if (alive) notify(error.message, true); });
    return () => { alive = false; };
  }, [items, notify]);
  const recommendations: Record<string, string> = {
    links: t("Revoke links once recipients finish reviewing them.", "Отзывайте ссылки после просмотра получателями."),
    fields: t("Share only the metrics the recipient needs.", "Открывайте только показатели, которые нужны получателю."),
    sessions: t("Review and end unused sessions in Settings.", "Проверяйте и завершайте лишние сеансы в настройках."),
    totp: t("Enable 2FA in Settings.", "Включите двухфакторную аутентификацию в настройках."),
    shielded: t("Use a fresh shielded receiving address for every Testnet invoice.", "Используйте новый защищённый адрес для каждого Testnet-счёта."),
  };
  return <>
    {score && <section className="surface form-card">
      <h2>{t("Privacy Score", "Оценка приватности", "Құпиялық бағасы")} · {score.score}/100</h2>
      <progress aria-label={t("Privacy Score", "Оценка приватности", "Құпиялық бағасы")} value={score.score} max={100}/>
      <p>{t("A checklist for sharing and session hygiene. This score does not measure anonymity.", "Оценка настроек доступа и сеансов. Она не измеряет анонимность.")}</p>
      {Object.entries(score.checks).map(([key, check]) => <div className="list-row" key={key}>
        <div><strong>{{links:t("Active links", "Активные ссылки"), fields:t("Most fields in one active report", "Максимум полей в активном отчёте"), sessions:t("Active sessions", "Активные сеансы"), totp:t("Two-factor authentication", "Двухфакторная аутентификация"), shielded:t("Shielded Testnet invoices", "Защищённые Testnet-счета")}[key]} · {check.observed}</strong>
          <p>{check.points < check.max && recommendations[key]}</p></div><strong>{check.points}/{check.max}</strong>
      </div>)}
      <p>{t("Subtract 10 per active link, disclosed field in the widest active report, and session beyond the first. Each category has a floor of zero.", "За каждую активную ссылку, поле в самом подробном активном отчёте и сеанс сверх первого вычитается 10 баллов. Минимум по каждой категории — ноль.")}</p>
      {score.checks.totp && <p>{t("Two-factor authentication contributes 20 points when enabled.", "Включённая двухфакторная аутентификация добавляет 20 баллов.")}</p>}
      {score.checks.shielded && <p>{t("Shielded address usage contributes up to 20 points in proportion to verified Testnet invoices.", "За защищённые адреса начисляется до 20 баллов пропорционально доле проверенных Testnet-счетов.")}</p>}
    </section>}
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
        <form onChange={() => setPreview(undefined)} onSubmit={async e => {
          e.preventDefault(); const data = new FormData(e.currentTarget);
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          const fields = data.getAll("field");
          if (!fields.length) return notify(t("Select at least one metric.", "Выберите хотя бы один показатель."), true);
          setBusy(true);
          try {
            const body = { mode, fields, hours: Number(data.get("hours")), max_views: Number(data.get("max_views")) || null };
            if (submitter?.value === "preview") {
              const report = await api<{values: Record<string, string | number>}>("disclosures/preview", body);
              setPreview(report.values);
              return;
            }
            const result = await api<{ token: string }>("disclosures", body);
            setLink(`${window.location.origin}/report/${result.token}`); await refresh();
            notify(t("Temporary report created", "Временный отчёт создан"));
          } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
        }}>
          <label className="checkbox"><input type="checkbox" name="field" value="received" defaultChecked/>{t("Total received (ZEC)", "Всего получено (ZEC)")}</label>
          <label className="checkbox"><input type="checkbox" name="field" value="paid"/>{t("Paid invoice count", "Количество оплаченных счетов")}</label>
          <label className="checkbox"><input type="checkbox" name="field" value="outstanding"/>{t("Unsettled invoice count", "Количество неоплаченных счетов")}</label>
          <label>{t("Valid for", "Срок действия")}<select name="hours" defaultValue="24"><option value="1">{t("1 hour", "1 час")}</option><option value="24">{t("24 hours", "24 часа")}</option><option value="168">{t("7 days", "7 дней")}</option></select></label>
          <label>{t("View limit (1 for single use)", "Лимит просмотров (1 для одноразовой ссылки)")}<input name="max_views" type="number" min="1" max="1000" placeholder={t("Unlimited", "Без ограничений")}/></label>
          <div className="action-row"><Button variant="solid" type="submit" disabled={busy}>{t("Create disclosure link", "Создать ссылку")}</Button>
            <Button type="submit" value="preview" disabled={busy}>{t("Privacy Preview", "Предпросмотр приватности")}</Button></div>
        </form>
        {preview && <dl className="checkout-details">{["received","paid","outstanding"].map(field => <div key={field}>
          <dt>{reportField(field, t)}</dt><dd>{preview[field] ?? t("Hidden", "Скрыто")}</dd></div>)}</dl>}
        {link && <div className="revealed"><input aria-label={t("Disclosure URL", "Ссылка на отчёт")} readOnly value={link}/><Button onClick={() => copyWithFeedback(link, t, notify)} aria-label={t("Copy disclosure URL", "Копировать ссылку")}><Copy size={15}/></Button><a href={link} className={buttonClass()} aria-label={t("Open disclosure", "Открыть отчёт")}><ExternalLink size={15}/></a></div>}
      </section>
    </div>
    <section className="surface form-card"><h2>{t("Shared reports and access log", "Отчёты и журнал доступа")}</h2>
      {loading ? <div className="skeleton" style={{height:70}}/> : items.length === 0 ? <Empty title={t("No shared reports yet", "Отчёты ещё не публиковались")}/> : <div className="list">
        {items.map(item => <div key={item.id} className="list-row"><div><strong>{item.fields.map(field => reportField(field, t)).join(" · ")}</strong>
          <p>{item.revoked ? t("Revoked", "Отозван") : date(item.expires)} · {item.views}{item.max_views !== null && ` / ${item.max_views}`} {t("views", "просмотров")}</p>
          {access?.id === item.id && <p>{access.times.length ? access.times.map(time => new Date(time * 1000).toLocaleString(interfaceLocale())).join(" · ") : t("No views recorded", "Просмотров пока нет")}</p>}</div>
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
  const request = useRef<{token: string; result: Promise<typeof data>}>(undefined);
  useEffect(() => {
    const controller = { active: true };
    if (request.current?.token !== token) request.current = {token, result: api<typeof data>(`reports/${token}`)};
    request.current.result.then(result => { if (controller.active) setData(result); }, failure => { if (controller.active) setError(failure.message); });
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

type AssistantResult = {
  answer: string;
  draft?: Prefill;
  comparison?: {current: string; previous: string; change: number | null};
  report?: {start: string; end: string; income: string; expenses: string};
  series?: {date: string; income: string; expense: string}[];
  facts?: Record<string, string | number | null>;
};

export function Assistant({ t, mode, notify, prefill, external, locale }: Feature & {
  prefill?: (draft: Prefill) => void; external: boolean; locale: Locale;
}) {
  const [text, setText] = useState("");
  const [history, setHistory] = useState<(AssistantResult & {question: string})[]>([]);
  const [busy, setBusy] = useState(false);
  const examples = [
    t("How much did I earn this month?", "Какой доход за месяц?"), t("Show my unpaid invoices.", "Покажи неоплаченные счета."),
    t("Which expense category is the largest?", "Какая категория расходов самая большая?"),
    t("Generate a monthly financial report.", "Сформируй месячный отчёт."),
    t("Forecast cash flow", "Сделай прогноз"), t("Show anomalies", "Покажи аномалии"),
    t("Show income chart", "Покажи график доходов"), t("Create an invoice for 50 000 KZT", "Создай счёт на 50 000 тенге"),
  ];
  const ask = async (question: string) => {
    if (busy || question.trim().length < 2) return;
    setBusy(true);
    try { const result = await api<AssistantResult>("assistant", {mode, question}); setHistory(previous => [...previous, {...result, question}]); setText(""); }
    catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
  };
  return <section className="surface form-card"><h2>{t("Ask about your workspace", "Задайте вопрос о своих финансах")}</h2>
    <p>{t("The local assistant uses workspace records and rule-based analysis.", "Локальный помощник анализирует данные пространства по заданным правилам.")}</p>
    <div className="action-row">{examples.map(example => <Button key={example} onClick={() => ask(example)} disabled={busy}>{example}</Button>)}</div>
    <div className="chat" aria-live="polite">{history.map((row, index) => <div key={index}><strong>{row.question}</strong>{row.answer && <p>{row.answer}</p>}
      {row.facts && <pre>{JSON.stringify(row.facts, null, 2)}</pre>}
      {prefill && row.draft && <Button onClick={() => prefill({ ...row.draft, title:t("Draft invoice", "Черновик счёта") })}>{t("Review invoice draft", "Открыть черновик счёта")}</Button>}
      {row.comparison && <p>{t("This month", "Этот месяц")} · {row.comparison.current} ZEC<br/>
        {t("Previous period of equal length", "Предыдущий период той же длительности")} · {row.comparison.previous} ZEC<br/>
        {row.comparison.change === null ? t("No prior income for percentage comparison.", "В предыдущем периоде дохода для расчёта процентов нет.") : `${row.comparison.change}%`}</p>}
      {row.report && <><p>{row.report.start} — {row.report.end} (UTC)<br/>
        {t("Income", "Доходы")} · {row.report.income} ZEC · {t("Expenses", "Расходы")} · {row.report.expenses} ZEC</p>
        <ReportButton path={`export.pdf?mode=${mode}&start=${row.report.start}&end=${row.report.end}`}>PDF</ReportButton></>}
      {row.series && <div className="chart-frame">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width:540,height:220}}>
          <LineChart data={row.series.map(point => ({...point,income:Number(point.income),expense:Number(point.expense)}))}>
            <XAxis dataKey="date" minTickGap={24}/><YAxis/><Tooltip/>
            <Line name={t("Income", "Доходы")} dataKey="income" stroke="var(--gold-text)" isAnimationActive={false}/>
            <Line name={t("Expenses", "Расходы")} dataKey="expense" stroke="var(--plot-secondary)" isAnimationActive={false}/>
          </LineChart>
        </ResponsiveContainer>
      </div>}
    </div>)}</div>
    <form onSubmit={e => {e.preventDefault(); void ask(text);}}><label>{t("Your question", "Ваш вопрос")}<input value={text} onChange={e => setText(e.target.value)} minLength={2} maxLength={400} required/></label>
      <Button type="submit" variant="solid" disabled={busy}>{busy ? t("Analyzing…", "Анализируем…") : t("Ask assistant", "Спросить")}</Button></form>
    {external && <details className="dashboard-widgets">
      <summary>{t("Explain totals with OpenAI", "Объяснить итоги с помощью OpenAI")}</summary>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true);
        const form = e.currentTarget;
        try {
          const result = await api<AssistantResult>("assistant/explain", {mode, locale, consent:new FormData(form).has("consent")});
          setHistory(previous => [...previous, {...result, question:t("OpenAI explanation of 30-day totals", "Пояснение OpenAI к итогам за 30 дней")}]);
          form.reset();
        } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
      }}>
        <label className="checkbox"><input type="checkbox" name="consent" required/>
          {t("Send the 30-day income and expense totals in ZEC and the workspace mode to OpenAI for this explanation.", "Отправить в OpenAI суммы доходов и расходов в ZEC за 30 дней и режим кабинета для этого пояснения.")}</label>
        <Button type="submit" disabled={busy}>{t("Send totals and explain", "Отправить итоги и получить пояснение")}</Button>
      </form>
    </details>}
  </section>;
}

export function Merchant({ t, mode, notify, prefill }: Feature & { prefill: (value: Prefill) => void }) {
  const {items, loading, refresh} = useList<{ id: string; name: string; sales: number; published: boolean; checkout_mode: Mode; testnet_checkout_configured: boolean; description: string; logo: string | null;
    products: { id: string; name: string; amount: string; category: string; stock: number | null; image: string | null }[] }>(`stores?mode=${mode}`, notify);
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>, store?: string) => {
    event.preventDefault(); const form = event.currentTarget; const data = new FormData(form);
    setSaving(true);
    try {
      await api(store ? `stores/${store}/products` : "stores", store ? { name: data.get("name"), amount: data.get("amount"), category: data.get("category"),
        stock: data.get("stock") === "" ? null : Number(data.get("stock")), image: await catalogImage(data.get("image")) } : { name: data.get("name") });
      form.reset(); await refresh(); notify(t("Saved", "Сохранено"));
    } catch (error) { notify((error as Error).message, true); } finally { setSaving(false); }
  };
  return <>
    <section className="surface form-card"><h2>{t("Create a store", "Создать магазин")}</h2>
      <form className="inline-form" onSubmit={e => submit(e)}><label>{t("Store name", "Название магазина")}<input name="name" maxLength={100} required/></label>
        <Button variant="solid" type="submit" disabled={saving}><Plus size={16}/> {t("Add store", "Добавить магазин")}</Button></form></section>
    {loading ? <div className="skeleton" style={{height:100}}/> : !items.length ? <Empty title={t("No stores yet", "Магазинов пока нет")}/> : items.map(store => <section key={store.id} className="surface form-card">
      <div className="panel-heading"><div>{store.logo && <img className="store-logo" src={store.logo} alt=""/>}<h2>{store.name}</h2><p>{store.sales} {t("settled orders", "оплаченных заказов")}</p></div><Button onClick={() => prefill({store_id: store.id})}>{t("New order", "Новый заказ")}</Button></div>
      <form className="inline-form" onSubmit={async e => {
        e.preventDefault(); const element = e.currentTarget; const form = new FormData(element); setSaving(true);
        try {
          await api(`stores/${store.id}/publication`, {description: form.get("description"), published: form.has("published"), mode: form.get("checkout_mode"),
            logo: form.has("remove-logo") ? null : await catalogImage(form.get("logo"))}, {}, "PATCH");
          const file = element.elements.namedItem("logo") as HTMLInputElement;
          file.value = "";
          await refresh(); notify(t("Storefront saved", "Витрина сохранена"));
        } catch (error) { notify((error as Error).message, true); } finally { setSaving(false); }
      }}>
        <label>{t("Public description", "Публичное описание")}<input name="description" maxLength={500} defaultValue={store.description}/></label>
        <label>{t("Store logo", "Логотип магазина")}<input name="logo" type="file" accept="image/png,image/jpeg,image/webp"/></label>
        {store.logo && <label className="checkbox"><input name="remove-logo" type="checkbox"/>{t("Remove logo", "Убрать логотип")}</label>}
        <label>{t("Store payment mode", "Режим оплаты витрины", "Дүкеннің төлем режимі")}
          <select name="checkout_mode" defaultValue={store.checkout_mode}>
            <option value="demo">Demo Mode</option>
            <option value="testnet" disabled={!store.testnet_checkout_configured && store.checkout_mode !== "testnet"}>Zcash Testnet</option>
          </select>
        </label>
        {!store.testnet_checkout_configured && <small>{t("For Testnet, ask the operator to configure a verified receiving address pool.", "Для Testnet оператору нужно настроить пул проверенных адресов получения.", "Сынақ желісі үшін оператор тексерілген қабылдау мекенжайларының қорын баптауы керек.")}</small>}
        <label className="checkbox"><input type="checkbox" name="published" defaultChecked={store.published}/>{t("Publish storefront", "Опубликовать витрину", "Дүкен бетін жариялау")}</label>
        <Button type="submit" disabled={saving}>{t("Save storefront", "Сохранить витрину")}</Button>
        {store.published && <Link href={`/store/${store.id}`} className={buttonClass()}>{t("Open store", "Открыть магазин")}</Link>}
      </form>
      <form className="inline-form" onSubmit={e => submit(e, store.id)}><label>{t("Product or service", "Товар или услуга")}<input name="name" maxLength={100} required/></label>
        <label>{t("Category", "Категория")}<input name="category" maxLength={100}/></label>
        <label>{t("Price (ZEC)", "Цена (ZEC)")}<input name="amount" required inputMode="decimal"/></label>
        <label>{t("Stock total (optional)", "Общий остаток (необязательно)")}<input name="stock" type="number" min="0" max="100000"/></label>
        <label>{t("Product photo", "Фото товара")}<input name="image" type="file" accept="image/png,image/jpeg,image/webp"/></label>
        <Button type="submit" disabled={saving}>{t("Add to catalog", "Добавить в каталог")}</Button></form>
      {store.products.map(product => <div key={product.id} className="list-row"><div>{product.image && <img className="store-logo" src={product.image} alt=""/>}<strong>{product.name} · {product.amount} ZEC</strong></div>
        <div className="action-row"><form className="inline-form" onSubmit={async e => {
          e.preventDefault();
          const value = new FormData(e.currentTarget).get("stock");
          try { await api(`stores/${store.id}/products/${product.id}/stock`, {stock:value === "" ? null : Number(value)}, {}, "PATCH"); await refresh(); }
          catch (error) { notify((error as Error).message, true); }
        }}><label>{t("Set stock total", "Задать общий остаток")}<input name="stock" type="number" min="0" max="100000" defaultValue={product.stock ?? ""}/></label>
          <Button type="submit">{t("Save stock", "Сохранить остаток")}</Button></form>
        <Button onClick={() => prefill({title: product.name, amount: product.amount, store_id: store.id})}>{t("Create checkout", "Создать оплату")} <ArrowUpRight size={15}/></Button></div></div>)}
      {mode === "demo" && <Promotions store={store.id} t={t} notify={notify}/>}
    </section>)}
  </>;
}

function Promotions({ store, t, notify }: {store: string; t: Translate; notify: Notify}) {
  const path = `stores/${store}/promotions`;
  const {items, refresh} = useList<{code: string; percent: number; active: boolean}>(path, notify);
  const save = async (data: {code: string; percent: number; active: boolean}) => {
    try { await api(path, data, {}, "PUT"); await refresh(); }
    catch (error) { notify((error as Error).message, true); }
  };
  return <details className="dashboard-widgets">
    <summary>{t("Discount codes", "Промокоды")}</summary>
    <form className="inline-form" onSubmit={e => {
      e.preventDefault(); const form = new FormData(e.currentTarget);
      void save({code:String(form.get("code")), percent:Number(form.get("percent")), active:true});
    }}><label>{t("Code", "Код")}<input name="code" required minLength={3} maxLength={32}/></label>
      <label>{t("Discount (%)", "Скидка (%)")}<input name="percent" type="number" min="1" max="99" required/></label>
      <Button type="submit">{t("Save code", "Сохранить код")}</Button></form>
    {items.map(item => <div className="list-row" key={item.code}><strong>{item.code} · {item.percent}%</strong>
      <Button onClick={() => save({...item, active:!item.active})}>{item.active ? t("Deactivate", "Отключить") : t("Activate", "Включить")}</Button></div>)}
  </details>;
}

export function Automation({ t, mode, notify, prefill, updated }: Feature & { prefill: (value: Prefill) => void; updated: () => Promise<void> }) {
  const {items, refresh} = useList<{ id: string; name: string; amount: string; days: number; next_due: number; automatic: boolean; remind: boolean }>("templates", notify);
  const {items:runs, refresh:refreshRuns} = useList<{id: string; name: string; created: number}>("schedule-runs", notify);
  return <>
    <section className="surface form-card"><h2>{t("Recurring invoice template", "Шаблон регулярного счёта")}</h2>
      <form className="inline-form" onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget; const data = new FormData(form);
        try { await api("templates", {name: data.get("name"), amount: data.get("amount"), days: Number(data.get("days")), automatic: data.has("automatic"), remind: data.has("remind")}); form.reset(); await refresh(); notify(t("Template saved", "Шаблон сохранён")); }
        catch (error) { notify((error as Error).message, true); }
      }}><label>{t("Template title", "Название шаблона")}<input name="name" maxLength={100} required/></label>
        <label>{t("Amount (ZEC)", "Сумма (ZEC)")}<input name="amount" inputMode="decimal" required/></label>
        <label>{t("Repeat every (days)", "Интервал (дни)")}<input type="number" name="days" min="1" max="365" defaultValue="30" required/></label>
        {mode === "demo" && <label className="checkbox"><input type="checkbox" name="automatic"/>{t("Generate Demo invoices automatically", "Выставлять демо-счета автоматически")}</label>}
        <label className="checkbox"><input type="checkbox" name="remind"/>{t("Remind me when this template is due", "Напомнить о сроке выставления счёта", "Шот жасау уақыты келгенде еске салу")}</label>
        <Button type="submit" variant="solid">{t("Save template", "Сохранить")}</Button></form>
      <div className="list">{items.map(item => <div key={item.id} className="list-row"><div><strong>{item.name} · {item.amount} ZEC</strong>
        <p>{item.next_due <= Date.now()/1000 ? t("Reminder due", "Пора выставить счёт") : date(item.next_due)}</p></div>
        <div className="action-row"><Button onClick={() => prefill({title:item.name, amount:item.amount})}>{t("Prepare invoice", "Подготовить счёт")}</Button>
          {mode === "demo" && <Button onClick={() => api(`templates/${item.id}/schedule`, {automatic:!item.automatic}, {}, "PATCH").then(refresh).catch(e => notify(e.message, true))}>
            {item.automatic ? t("Pause schedule", "Приостановить") : t("Resume schedule", "Возобновить расписание", "Кестені жалғастыру")}</Button>}
          {!item.automatic && <Button aria-pressed={item.remind} onClick={() => api(`templates/${item.id}/schedule`, {remind: !item.remind}, {}, "PATCH").then(refresh).catch(e => notify(e.message, true))}>
            {item.remind ? t("Turn reminder off", "Выключить напоминание", "Еске салғышты өшіру") : t("Turn reminder on", "Включить напоминание", "Еске салғышты қосу")}
          </Button>}
          <Button onClick={() => api(`templates/${item.id}/advance`, {}).then(refresh).catch(e => notify(e.message, true))}>{t("Reschedule", "Перенести")}</Button>
          <Button onClick={() => api(`templates/${item.id}`, undefined, {}, "DELETE").then(refresh).catch(e => notify(e.message, true))}>{t("Delete", "Удалить")}</Button></div></div>)}</div>
    </section>
    {mode === "demo" && <section className="surface form-card">
      <div className="panel-heading"><h2>{t("Schedule history", "История запусков")}</h2><Button onClick={refreshRuns}>{t("Refresh", "Обновить")}</Button></div>
      {runs.length ? runs.map(run => <div className="list-row" key={run.id}><strong>{run.name}</strong><span>{new Date(run.created * 1000).toLocaleString(interfaceLocale())}</span></div>) :
        <Empty title={t("No automatic invoices yet", "Автоматических счетов пока нет")}/>}
    </section>}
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

export function Developer({ t, notify, member }: Feature & { member: boolean }) {
  const {items, refresh} = useList<{ id: string; name: string; uses: number; revoked: boolean }>("keys", notify);
  const [key, setKey] = useState("");
  const [language, setLanguage] = useState("js");
  const [origin, setOrigin] = useState("");
  const [response, setResponse] = useState<Invoice>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{input: string; key: string}>();
  const [buttonLabel, setButtonLabel] = useState("Pay with Zcash");
  useEffect(() => { setOrigin(window.location.origin); }, []);
  const endpoint = origin + "/api/sandbox/invoices";
  const code = language === "php" ?
    `<?php
$request = curl_init("${endpoint}");
curl_setopt_array($request, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . getenv('SHIELDPAY_KEY'),
        'Idempotency-Key: ' . bin2hex(random_bytes(16)),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode(['title' => 'Website order', 'amount' => '1.25']),
]);
$response = curl_exec($request);
if ($response === false || curl_getinfo($request, CURLINFO_RESPONSE_CODE) >= 400) {
    throw new RuntimeException('Could not create checkout');
}
echo $response;` : language === "js" ?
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
  const label = buttonLabel.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const embed = response?.mode === "demo" && response.public_id && label.trim()
    ? `<a href="${origin}/checkout/${response.public_id}" rel="noreferrer">${label}</a>` : "";
  return <>
    <section className="surface form-card"><div className="panel-heading"><div><h2>{t("Sandbox API keys", "Ключи Sandbox API")}</h2><p>{t("Keys create Demo invoices and are shown once.", "Ключи создают демо-счета и показываются один раз.")}</p></div><a className={buttonClass()} href="/api/docs" target="_blank" rel="noreferrer">OpenAPI <ExternalLink size={15}/></a></div>
      <form className="inline-form" onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget;
        try { const result = await api<{key: string}>("keys", {name: new FormData(form).get("name")}); setKey(result.key); form.reset(); await refresh(); notify(t("Sandbox key created", "Ключ создан")); }
        catch (error) { notify((error as Error).message, true); }
      }}><label>{t("Key name", "Название ключа")}<input name="name" maxLength={100} required/></label><Button type="submit" variant="solid"><KeyRound size={16}/>{t("Create key", "Создать ключ")}</Button></form>
      {key && <div className="revealed"><input readOnly value={key} aria-label={t("Sandbox API key", "Ключ API песочницы", "Сынақ API кілті")}/><Button onClick={() => copyWithFeedback(key, t, notify)}><Copy size={15}/>{t("Copy", "Копировать")}</Button></div>}
      {items.map(item => <div className="list-row" key={item.id}><strong>{item.name} · {item.uses} {t("requests", "запросов")}</strong>
        {item.revoked ? <span className="muted">{t("Revoked", "Отозван")}</span> : <Button onClick={() => api(`keys/${item.id}/revoke`, {}).then(() => { setKey(""); return refresh(); }).catch(e => notify(e.message, true))}>{t("Revoke", "Отозвать")}</Button>}</div>)}
    </section>
    <section className="surface form-card"><h2>{t("Interactive API sandbox", "Интерактивная песочница API")}</h2>
      <form onSubmit={async e => {
        e.preventDefault(); const form = new FormData(e.currentTarget);
        const body = {title:form.get("title"), amount:form.get("amount")};
        const input = JSON.stringify(body);
        const requestKey = attempt?.input === input ? attempt.key : crypto.randomUUID();
        setResponse(undefined); setAttempt({input,key:requestKey}); setBusy(true);
        try {
          setResponse(await api<Invoice>("sandbox/invoices", body, {Authorization:`Bearer ${String(form.get("key")).trim()}`, "Idempotency-Key":requestKey}));
          setAttempt(undefined); await refresh();
        } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
      }}>
        <label>{t("Sandbox key", "Ключ песочницы")}<input type="password" name="key" defaultValue={key} autoComplete="off" required/></label>
        <label>{t("Invoice title", "Название счёта")}<input name="title" required maxLength={120}/></label>
        <label>{t("Amount (ZEC)", "Сумма (ZEC)")}<input name="amount" required inputMode="decimal"/></label>
        <Button type="submit" disabled={busy} variant="solid">{t("Send sandbox request", "Выполнить запрос в песочнице")}</Button>
      </form>
      {response && <><pre>{JSON.stringify(response, null, 2)}</pre><Link className={buttonClass()} href={`/checkout/${response.public_id}`}>{t("Open checkout", "Открыть оплату")}</Link></>}
    </section>
    {member && <Webhooks t={t} notify={notify}/>}
    <section className="surface form-card"><div className="panel-heading"><h2>{t("Server integration", "Серверная интеграция")}</h2><select aria-label={t("Code language", "Язык кода", "Код тілі")} value={language} onChange={e => setLanguage(e.target.value)}><option value="js">JavaScript</option><option value="py">Python</option><option value="php">PHP</option></select></div>
      <pre>{code}</pre><Button onClick={() => copyWithFeedback(code, t, notify)}><Copy size={15}/>{t("Copy example", "Копировать пример")}</Button>
      <h2>{t("Embed a checkout link", "Вставка ссылки оплаты")}</h2>
      <label>{t("Payment button label", "Текст кнопки оплаты")}<input value={buttonLabel} maxLength={80} onChange={e => setButtonLabel(e.target.value)}/></label>
      {embed ? <pre>{embed}</pre> : <p>{t("Create a sandbox invoice above and enter a button label.", "Создайте демо-счёт выше и укажите текст кнопки.")}</p>}
      <Button disabled={!embed || busy} onClick={() => copyWithFeedback(embed, t, notify)}><Check size={15}/>{t("Copy HTML", "Копировать HTML")}</Button>
    </section>
  </>;
}
