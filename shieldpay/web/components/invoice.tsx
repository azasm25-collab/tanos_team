"use client";

import { interfaceLocale } from "@/lib/locale";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, CheckCircle2, Copy, FileText, Link2, ShieldCheck } from "lucide-react";
import { api, ApiError, copy, date, displayAmount, type Invoice, type Mode, type Translate } from "@/lib/api";
import { Empty, PageControls, Qr, Status, usePagination } from "./shared";
import { Button, buttonClass } from "./ui/button";
import { PaymentTicket } from "./payment-ticket";
import type { Prefill } from "./features";

type Notify = (message: string, error?: boolean) => void;

export function InvoiceForm({ t, mode, refresh, notify, initial, invoices, pos = false, onCreated }: {
  t: Translate; mode: Mode; refresh: () => Promise<void>; notify: Notify;
  initial?: Prefill; invoices?: Invoice[]; pos?: boolean; onCreated?: (invoice: Invoice) => void;
}) {
  const [createdId, setCreatedId] = useState<string>();
  const created = createdId ? invoices?.find(row => row.public_id === createdId) : undefined;
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!created?.can_pay) return;
    setClock(Date.now());
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [created?.can_pay, created?.expires]);
  const expired = !!created?.can_pay && created.expires * 1000 <= clock;
  const payable = created?.can_pay && !expired && (created.mode === "demo" || !!created.uri);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{ signature: string; key: string }>();
  const [error, setError] = useState("");
  const [currency, setCurrency] = useState(initial?.currency ?? "ZEC");
  const [posAmount, setPosAmount] = useState("");
  const [quote, setQuote] = useState<{zec: string; quote_token: string; quote_expires: number; source: string}>();
  const link = created ? `${window.location.origin}/checkout/${created.public_id}` : "";
  return <div className={pos ? "split-grid" : "invoice-editor"}>
    <section className="surface form-card">
      <div className="panel-heading"><div><h2>{t("Create invoice", "Создать счёт")}</h2><p>{t("Set the payment terms and share the checkout.", "Укажите условия и поделитесь ссылкой на оплату.")}</p></div><span className="icon-box gold"><FileText size={18}/></span></div>
      <form onChange={() => setQuote(undefined)} onSubmit={async e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        if (currency !== "ZEC" && !quote) {
          setBusy(true); setError("");
          try { setQuote(await api("rates/quote", {mode, currency, amount: form.get("amount")})); }
          catch (failure) { setError((failure as Error).message); }
          finally { setBusy(false); }
          return;
        }
        const body = { title: form.get("title"), recipient: form.get("recipient"), amount: quote?.zec ?? form.get("amount"),
          quote_token: quote?.quote_token,
          hours: Number(form.get("hours")), address: mode === "testnet" ? form.get("address") : undefined,
          description: form.get("description") ?? "", store_id: initial?.store_id, mode };
        const signature = JSON.stringify(body);
        const key = attempt?.signature === signature ? attempt.key : crypto.randomUUID();
        setAttempt({ signature, key }); setError(""); setBusy(true);
        try {
          const invoice = await api<Invoice>(pos ? "pos/invoices" : "invoices", body, {"Idempotency-Key": key});
          setCreatedId(invoice.public_id); onCreated?.(invoice);
          setAttempt(undefined);
          setQuote(undefined);
          notify(t("Invoice created", "Счёт создан"));
          await refresh();
        } catch (failure) { setError((failure as Error).message); }
        finally { setBusy(false); }
      }}><fieldset className="invoice-fields" disabled={busy}>
        {!pos && <label>{t("Invoice title", "Название счёта")}<input name="title" required maxLength={120} defaultValue={initial?.title} placeholder={t("e.g. Studio retainer", "Например, услуги студии")}/></label>}
        {pos && <input type="hidden" name="title" value={t("POS sale", "Продажа через кассу")}/>}
        <div className="field-grid">
          <label>{t(`Amount (${currency})`, `Сумма (${currency})`)}<input name="amount" required inputMode="decimal"
            {...(pos ? {value:posAmount, onChange:(event: React.ChangeEvent<HTMLInputElement>) => setPosAmount(event.target.value)} : {defaultValue:initial?.amount})}
            placeholder="0.00" pattern={currency === "ZEC" ? "[0-9]{1,8}(\\.[0-9]{1,8})?" : "[0-9]{1,10}(\\.[0-9]{1,2})?"}/></label>
          <label>{t("Invoice currency", "Валюта счёта")}<select value={currency} onChange={e => setCurrency(e.target.value)}>
            {["ZEC","KZT","USD","EUR"].map(code => <option key={code}>{code}</option>)}</select></label>
          <label>{t("Expires in", "Срок действия")}<select name="hours" defaultValue={pos ? "1" : "72"}><option value="1">{t("1 hour", "1 час")}</option><option value="24">{t("24 hours", "24 часа")}</option><option value="72">{t("3 days", "3 дня")}</option><option value="168">{t("7 days", "7 дней")}</option></select></label>
        </div>
        {pos && <div className="pos-keypad">
          {["1","2","3","4","5","6","7","8","9",".","0","⌫"].map(key => <Button key={key} type="button"
            aria-label={key === "⌫" ? t("Delete digit", "Удалить цифру") : key} onClick={() => {
              setQuote(undefined);
              setPosAmount(value => key === "⌫" ? value.slice(0,-1) : value.length >= 17 || (key === "." && value.includes(".")) ? value : value + key);
            }}>{key}</Button>)}
        </div>}
        <label>{t("Displayed recipient", "Получатель в счёте")}<input name="recipient" required maxLength={120} defaultValue={initial?.recipient ?? t("Studio North", "Студия North")}/></label>
        {mode === "testnet" && <label>{t("Fresh shielded Testnet address", "Новый защищённый Testnet-адрес")}<textarea name="address" rows={3} spellCheck={false} autoCapitalize="none" required maxLength={512} autoComplete="off" placeholder="utest1… / ztestsapling1…"/><small>{t("The receiving address must be tracked by the configured watch-only wallet.", "Адрес должен отслеживаться настроенным кошельком для просмотра.")}</small></label>}
        {!pos && <label>{t("Private description", "Закрытое описание")}<textarea name="description" maxLength={500} rows={2} defaultValue={initial?.description} placeholder={t("Optional, visible only to you", "Необязательно, видно только вам")}/></label>}
        {quote && <div className="callout"><span>{quote.zec} ZEC · {quote.source} · {t("Quote expires", "Котировка действует до")} {new Date(quote.quote_expires * 1000).toLocaleTimeString(interfaceLocale())}</span><Button type="button" disabled={busy} onClick={() => setQuote(undefined)}>{t("Clear quote", "Сбросить котировку")}</Button></div>}
        {error && <p className="error" role="alert">{error}</p>}
        <Button type="submit" variant="solid" disabled={busy}><Link2 size={16}/>{busy ? t("Working…", "Выполняется…") : currency !== "ZEC" && !quote ? t("Lock exchange rate", "Зафиксировать курс") : t("Create payment link", "Создать ссылку")}</Button>
      </fieldset></form>
    </section>
    {!pos && (created ?
      <PaymentTicket title={created.title} amount={payable ? created.remaining : created.amount} destination={created.address || created.recipient}
        mark={<Status value={expired ? "Expired" : created.status} t={t}/>}
        code={payable ? {value: created.uri || link, label: t("Payment QR code", "QR-код оплаты"), download: t("Download QR", "Скачать QR-код")} : undefined}
        caption={created.uri ? "ZIP 321 URI" : t("Checkout link", "Ссылка на оплату", "Төлем сілтемесі")}>
        <div className="ticket-actions"><Button onClick={() => copy(link).then(() => notify(t("Link copied", "Ссылка скопирована")), e => notify(e.message, true))}><Copy size={15}/>{t("Copy link", "Копировать")}</Button>
          <Link className={buttonClass("solid")} href={`/checkout/${created.public_id}`}>{t("Open checkout", "Открыть оплату")} <ArrowUpRight size={15}/></Link></div>
        <a className="text-link" href={`mailto:?subject=${encodeURIComponent(t("ShieldPay invoice", "Счёт ShieldPay"))}&body=${encodeURIComponent(link)}`}>{t("Share by email", "Поделиться по почте")}</a>
      </PaymentTicket> :
      <PaymentTicket title={t("Payment link", "Ссылка на оплату", "Төлем сілтемесі")} mark={<Link2 size={19}/>}>
        <Empty title={t("Your payment link will appear here", "Здесь появится ссылка на оплату")} description={t("Each invoice includes a shareable checkout and a QR code.", "У каждого счёта есть страница оплаты и QR-код.")}/>
      </PaymentTicket>)}
  </div>;
}

const QR_DOCTOR_ORIGIN = "https://zec-qr-doctor.vercel.app";

export function InvoiceTable({ invoices, t, notify, filter = "", refresh, duplicate, readOnly = false, qrDoctor = false }: {
  invoices: Invoice[]; t: Translate; notify: Notify; filter?: string; refresh: () => Promise<void>;
  duplicate?: (draft: Prefill) => void; qrDoctor?: boolean; readOnly?: boolean;
}) {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState("");
  const [sharing, setSharing] = useState(false);
  const sent = useRef<{ target: Window; id: string; timer: number } | null>(null);
  useEffect(() => {
    if (!qrDoctor) return;
    function acknowledged(event: MessageEvent) {
      const share = sent.current;
      if (!share || event.origin !== QR_DOCTOR_ORIGIN || event.source !== share.target ||
          event.data?.type !== "qr-doctor.received.v1" || event.data.id !== share.id) return;
      clearTimeout(share.timer);
      sent.current = null; setSharing(false);
      notify(t("Sent to QR Doctor", "QR отправлен в QR Doctor"));
    }
    window.addEventListener("message", acknowledged);
    return () => window.removeEventListener("message", acknowledged);
  }, [qrDoctor, notify, t]);

  useEffect(() => () => { clearTimeout(sent.current?.timer); }, []);

  async function shareQr(row: Invoice) {
    const target = window.opener;
    if (!target || target.closed) {
      notify(t("Start from Connect ShieldPay in QR Doctor.", "Откройте ShieldPay через QR Doctor."), true);
      return;
    }
    setSharing(true);
    try {
      const invoice = await api<Invoice>("invoices/" + encodeURIComponent(row.id!));
      const payload = invoice.mode === "demo"
        ? window.location.origin + "/checkout/" + invoice.public_id
        : invoice.can_pay ? invoice.uri : null;
      if (!payload) {
        notify(t("This invoice has no active payment QR.", "У счёта нет активного QR."), true);
        return;
      }
      const id = crypto.randomUUID();
      const timer = window.setTimeout(() => {
        sent.current = null; setSharing(false);
        notify(t("QR Doctor did not respond. Reconnect and try again.", "QR Doctor не ответил. Подключитесь заново."), true);
      }, 5000);
      sent.current = { target, id, timer };
      target.postMessage({ type: "shieldpay.qr.v1", id, payload, mode: invoice.mode }, QR_DOCTOR_ORIGIN);
    } catch (error) {
      clearTimeout(sent.current?.timer);
      sent.current = null;
      notify((error as Error).message, true);
    } finally { if (!sent.current) setSharing(false); }
  }
  const [history, setHistory] = useState<{ id: string; events: {status: string; created: number}[] }>();
  const filtered = invoices.filter(row => (!status || row.status === status) &&
    `${row.title} ${row.recipient}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const page = usePagination(filtered);
  return <section className="surface transactions-card">
    <div className="panel-heading"><div><h2>{t("Invoices", "Счета")}</h2><p>{t("Share links, check settlement and download receipts.", "Делитесь ссылками, проверяйте оплату и скачивайте квитанции.")}</p></div>
      <select value={status} onChange={e => { setStatus(e.target.value); page.setIndex(0); }} aria-label={t("Invoice status", "Статус счёта")}>
        <option value="">{t("All statuses", "Все статусы")}</option>
        {[["Pending","Ожидает"],["Confirming","Подтверждается"],["Paid","Оплачен"],["Underpaid","Недоплата"],["Overpaid","Переплата"],["Expired","Истёк"],["Cancelled","Отменён"]].map(([state, ru]) => <option key={state} value={state}>{t(state, ru)}</option>)}
      </select>
    </div>
    {!filtered.length ? <Empty title={t("No matching invoices", "Счета не найдены")}/> : <div className="table-wrap"><table><thead>
      <tr><th>{t("Reference", "Счёт")}</th><th>{t("Amount", "Сумма")}</th><th>{t("Status", "Статус")}</th><th>{t("Expires", "Действует до")}</th><th>{t("Actions", "Действия")}</th></tr></thead>
      <tbody>{page.rows.map(row => <tr key={row.public_id}><td><strong>{row.title}</strong><small>{row.recipient}</small>
        {history?.id === row.id && <ol className="invoice-history">{history?.events.map((event, index) => <li key={index}>
          <Status value={event.status} t={t}/> <time>{new Date(event.created * 1000).toLocaleString(interfaceLocale())}</time>
        </li>)}</ol>}</td><td>{displayAmount(row.amount, 2)} ZEC</td><td><Status value={row.status} t={t}/></td><td>{date(row.expires)}</td><td>
        <div className="action-row compact">{qrDoctor && row.id && (row.mode === "demo" || row.can_pay) && <Button disabled={sharing} onClick={() => void shareQr(row)}>{t("Check QR in QR Doctor", "Проверить QR в QR Doctor")}</Button>}<Link href={`/checkout/${row.public_id}`} className="text-link">{t("Checkout", "Оплата")} <ArrowUpRight size={13}/></Link>
          <button title={t("Copy payment link", "Копировать ссылку")} aria-label={t("Copy payment link", "Копировать ссылку")} className="small-button" onClick={() =>
            copy(`${window.location.origin}/checkout/${row.public_id}`).then(() => notify(t("Link copied", "Ссылка скопирована")), e => notify(e.message, true))}><Copy size={15}/></button>
          {!readOnly && row.mode === "testnet" && <Button disabled={!!pending} onClick={async () => {
            setPending(row.public_id);
            try { await api(`checkout/${row.public_id}/refresh`, {}); await refresh(); notify(t("Wallet status updated", "Статус обновлён")); }
            catch (e) { notify((e as Error).message, true); } finally { setPending(""); }
          }}>{pending === row.public_id ? "…" : t("Check wallet", "Проверить")}</Button>}
          {["Paid","Overpaid"].includes(row.status) && <a className="text-link" href={`/api/invoices/${row.id}/receipt`}>PDF</a>}
          {row.id && <Button aria-expanded={history?.id === row.id} onClick={async () => {
            if (history?.id === row.id) { setHistory(undefined); return; }
            try { setHistory({id:row.id!,events:await api(`invoices/${row.id}/history`)}); }
            catch (error) { notify((error as Error).message, true); }
          }}>{t("History", "История")}</Button>}
          {!readOnly && duplicate && <Button onClick={() => duplicate({title:row.title, amount:row.amount, recipient:row.recipient, description:row.description, store_id:row.store_id})}>{t("Duplicate", "Дублировать")}</Button>}
          {!readOnly && row.status === "Pending" && <Button disabled={!!pending} onClick={async () => {
            if (!window.confirm(t("Cancel this invoice?", "Отменить этот счёт?"))) return;
            setPending(row.public_id);
            try { await api(`invoices/${row.id}/cancel`, {}); await refresh(); }
            catch (error) { notify((error as Error).message, true); } finally { setPending(""); }
          }}>{t("Cancel", "Отменить")}</Button>}
        </div></td></tr>)}</tbody></table></div>}
    <PageControls {...page} t={t}/>
  </section>;
}

export function Checkout({ token, t, notify, embedded = false, onUpdate }: {
  token: string; t: Translate; notify: Notify; embedded?: boolean; onUpdate?: (invoice: Invoice) => void;
}) {
  const [invoice, setInvoice] = useState<Invoice>();
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [outcome, setOutcome] = useState("exact");
  const [observed, setObserved] = useState(false);
  const [retry, setRetry] = useState<"observe" | "confirm">();
  const [clock, setClock] = useState(() => Date.now());
  const updating = useRef(false);
  const revision = useRef(0);
  useEffect(() => { if (invoice) onUpdate?.(invoice); }, [invoice, onUpdate]);
  useEffect(() => {
    let active = true;
    const storageKey = `shieldpay-demo-event:${token}`;
    const saved = sessionStorage.getItem(storageKey);
    if (saved) {
      const [savedKey, stage, savedOutcome] = saved.split(":");
      setKey(savedKey);
      setObserved(stage !== "observe");
      if (stage === "observe" || stage === "confirm") setRetry(stage);
      if (savedOutcome) setOutcome(savedOutcome);
    }
    const update = () => {
      if (updating.current || !navigator.onLine) return;
      const current = ++revision.current;
      return api<Invoice>(`checkout/${token}`).then(data => {
        if (active && current === revision.current) { setInvoice(data); setError(""); setOffline(false); }
      }, failure => { if (active && current === revision.current) setError(failure.message); });
    };
    void update();
    let streamReady = false;
    const stream = new EventSource(`/api/checkout/${token}/events`);
    stream.onmessage = event => {
      streamReady = true;
      if (updating.current || !navigator.onLine) return;
      revision.current++;
      setInvoice(JSON.parse(event.data) as Invoice); setError(""); setOffline(false);
    };
    stream.onerror = () => { streamReady = false; void update(); };
    const disconnected = () => {
      revision.current++;
      setOffline(true);
    };
    const connected = () => { void update(); };
    if (!navigator.onLine) disconnected();
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", connected);
    const timer = setInterval(() => { if (!streamReady) void update(); }, 6500);
    const tick = setInterval(() => setClock(Date.now()), 1000);
    return () => {
      active = false; stream.close(); clearInterval(timer); clearInterval(tick);
      window.removeEventListener("offline", disconnected); window.removeEventListener("online", connected);
    };
  }, [token]);

  const simulate = async (stage: "observe" | "confirm") => {
    if (!navigator.onLine) return;
    setBusy(true); updating.current = true; revision.current++;
    const current = key || crypto.randomUUID();
    const storageKey = `shieldpay-demo-event:${token}`;
    setKey(current);
    setRetry(stage);
    sessionStorage.setItem(storageKey, [current, stage, outcome].join(":"));
    try {
      setInvoice(await api(`checkout/${token}/simulate`, { outcome, stage, key: current }));
      setObserved(stage === "observe");
      setRetry(undefined);
      if (stage === "observe") sessionStorage.setItem(storageKey, [current, "observed", outcome].join(":"));
      else { sessionStorage.removeItem(storageKey); setKey(""); }
      notify(stage === "observe" ? t("Demo payment detected", "Демо-платёж обнаружен") : t("Demo payment confirmed", "Демо-платёж подтверждён"));
    } catch (failure) {
      // Preserve the original key when the server may already have accepted the payment.
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 &&
          ![408, 429].includes(failure.status)) {
        sessionStorage.removeItem(storageKey);
        setKey(""); setRetry(undefined); setObserved(false); setOutcome("exact");
        try { setInvoice(await api<Invoice>(`checkout/${token}`)); }
        catch (error) { setError((error as Error).message); }
      }
      notify((failure as Error).message, true);
    }
    finally { updating.current = false; setBusy(false); }
  };
  return <div className={embedded ? "pos-checkout" : "public-page"}>
    <section className="surface public-card invoice-checkout">
      {offline ? <Empty title={t("Checkout unavailable", "Оплата недоступна")} description={t("Connection lost. Current payment status is unavailable.", "Нет соединения. Текущий статус оплаты недоступен.")}/> : error ? <Empty title={t("Checkout unavailable", "Оплата недоступна")} description={error}/> : !invoice ? <div className="skeleton" style={{height:220}}/> : <>
        <div className="checkout-summary">
          <div className="panel-heading"><span className="checkout-mode">{invoice.mode === "demo" ? "Demo Mode" : "Zcash Testnet"}</span><Status value={invoice.status} t={t}/></div>
          <div className="checkout-heading">{invoice.store_logo && <img className="store-logo" src={invoice.store_logo} alt=""/>}
            <span className={`icon-box gold ${["Paid", "Overpaid"].includes(invoice.status) ? "payment-success" : ""}`}>{["Paid", "Overpaid"].includes(invoice.status) ? <CheckCircle2 size={21}/> : <ArrowDownLeft size={21}/>}</span><h1>{invoice.title}</h1><p>{invoice.recipient}</p>
            <strong>{displayAmount(invoice.amount, 2)} <small>ZEC</small></strong></div>
          <dl className="checkout-details"><div><dt>{t("Received", "Получено")}</dt><dd>{displayAmount(invoice.received)} ZEC</dd></div>
            <div><dt>{t("Confirming", "Подтверждается")}</dt><dd>{displayAmount(invoice.pending)} ZEC</dd></div>
            <div><dt>{t("Remaining", "Осталось оплатить")}</dt><dd>{displayAmount(invoice.remaining)} ZEC</dd></div>
            <div><dt>{t("Expires", "Действует до")}</dt><dd><time dateTime={new Date(invoice.expires * 1000).toISOString()}>{new Date(invoice.expires * 1000).toLocaleString(interfaceLocale())}</time></dd></div></dl>
          {invoice.fiat_quote && <p>{invoice.fiat_quote.amount} {invoice.fiat_quote.currency} · {invoice.fiat_quote.source}</p>}
          {invoice.order_items && <ul>{invoice.order_items.map(item => <li key={item.id}>{item.quantity} × {item.name} · {item.amount} ZEC</li>)}</ul>}
          {invoice.can_pay && <p className="checkout-timer">{t("Time left", "Осталось времени")} · {countdown(invoice.expires, clock)}</p>}
          {invoice.status === "Confirming" && <label>{t("Confirmations", "Подтверждения")} · {invoice.current_confirmations}/{invoice.confirmations}
            <progress max={invoice.confirmations} value={invoice.current_confirmations}/></label>}
          {!embedded && ["Paid","Overpaid"].includes(invoice.status) && <div className="action-row">
            <a className={buttonClass()} href={`/api/checkout/${token}/receipt`}>{t("Download receipt", "Скачать квитанцию")}</a>
            <a className="text-link" href={`mailto:?subject=${encodeURIComponent(t("ShieldPay receipt", "Квитанция ShieldPay"))}&body=${encodeURIComponent(window.location.origin + "/api/checkout/" + token + "/receipt")}`}>{t("Share by email", "Поделиться по почте")}</a>
          </div>}
        </div>
        {invoice.mode === "demo" ? <div className="checkout-controls">
          {embedded && invoice.can_pay && invoice.expires * 1000 > clock && <Qr value={`${window.location.origin}/checkout/${token}`} label={t("Payment QR code", "QR-код оплаты")}/>}
          <p className="callout"><ShieldCheck size={18}/>{t("Demo payments are simulated. No funds are transferred.", "Демо-платежи симулируются. Средства не переводятся.")}</p>
          {retry ? <Button variant="solid" onClick={() => simulate(retry)} disabled={busy}>{t("Retry demo payment", "Повторить демо-платёж", "Демо төлемді қайталау")}</Button> : observed && invoice.status === "Confirming" ? <Button variant="solid" onClick={() => simulate("confirm")} disabled={busy}>{t("Confirm demo payment", "Подтвердить демо-платёж")}</Button>
            : invoice.can_pay && invoice.expires * 1000 > clock && invoice.pending === "0" && <><select aria-label={t("Demo payment scenario", "Сценарий оплаты")} value={outcome} onChange={e => setOutcome(e.target.value)}>
              <option value="exact">{t("Exact amount", "Точная сумма")}</option><option value="partial">{t("Partial payment", "Частичная оплата")}</option><option value="over">{t("Overpayment", "Переплата")}</option></select>
              <Button variant="solid" onClick={() => simulate("observe")} disabled={busy}>{t("Simulate payment", "Симулировать оплату")}</Button></>}
        </div> : <div className="checkout-controls">
          {invoice.can_pay && invoice.uri && invoice.expires * 1000 > clock && <PaymentTicket
            title={t("Payment request", "Запрос на оплату", "Төлем сұрауы")}
            code={{value: invoice.uri, label: t("ZIP-321 payment QR", "QR-код ZIP-321")}}
            amount={invoice.remaining} destination={invoice.address ?? undefined} caption="ZIP 321 URI">
            <a href={invoice.uri} className={buttonClass("solid")}>{t("Open in Zcash wallet", "Открыть в Zcash-кошельке")} <ArrowUpRight size={16}/></a>
            <Button onClick={() => copy(invoice.uri!).then(() => notify(t("Wallet URI copied", "Запрос кошелька скопирован")), e => notify(e.message, true))}><Copy size={15}/> {t("Copy wallet request", "Копировать запрос")}</Button>
            <p className="muted">{t("Confirm the amount and fee in your Testnet wallet.", "Подтвердите сумму и комиссию в Testnet-кошельке.")}</p>
          </PaymentTicket>}
          <Button disabled={busy} onClick={async () => {
            setBusy(true); updating.current = true; revision.current++;
            try { setInvoice(await api(`checkout/${token}/refresh`, {})); notify(t("Wallet status updated", "Статус обновлён")); }
            catch (failure) { notify((failure as Error).message, true); } finally { updating.current = false; setBusy(false); }
          }}>{busy ? t("Checking…", "Проверяем…") : t("Check Testnet status", "Проверить Testnet")}</Button>
        </div>}
      </>}
    </section>
    {!embedded && <Link className="text-link" href="/"><ArrowLeft size={14}/>{t("Back to ShieldPay", "Вернуться в ShieldPay")}</Link>}
  </div>;
}

export function countdown(expires: number, clock: number) {
  const seconds = Math.max(0, Math.ceil((expires * 1000 - clock) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
}
