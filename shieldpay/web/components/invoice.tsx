"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, CheckCircle2, Copy, FileText, Link2, ShieldCheck } from "lucide-react";
import { api, copy, date, displayAmount, type Invoice, type Mode, type Translate } from "@/lib/api";
import { Brand, Empty, Qr, Status } from "./shared";
import { Button, buttonClass } from "./ui/button";

type Notify = (message: string, error?: boolean) => void;

export function InvoiceForm({ t, mode, refresh, notify, initial }: {
  t: Translate; mode: Mode; refresh: () => Promise<void>; notify: Notify;
  initial?: { title?: string; amount?: string; store_id?: string };
}) {
  const [created, setCreated] = useState<Invoice>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<{ signature: string; key: string }>();
  const [error, setError] = useState("");
  const link = created ? `${window.location.origin}/checkout/${created.public_id}` : "";
  return <div className="split-grid">
    <section className="surface form-card">
      <div className="panel-heading"><div><h2>{t("Create invoice", "Создать счёт")}</h2><p>{t("Set the payment terms and share the checkout.", "Укажите условия и поделитесь ссылкой на оплату.")}</p></div><span className="icon-box gold"><FileText size={18}/></span></div>
      <form onSubmit={async e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const body = { title: form.get("title"), recipient: form.get("recipient"), amount: form.get("amount"),
          hours: Number(form.get("hours")), address: mode === "testnet" ? form.get("address") : undefined,
          description: form.get("description"), store_id: initial?.store_id, mode };
        const signature = JSON.stringify(body);
        const key = attempt?.signature === signature ? attempt.key : crypto.randomUUID();
        setAttempt({ signature, key }); setError(""); setBusy(true);
        try {
          setCreated(await api("invoices", body, {"Idempotency-Key": key}));
          setAttempt(undefined);
          notify(t("Invoice created", "Счёт создан"));
          await refresh();
        } catch (failure) { setError((failure as Error).message); }
        finally { setBusy(false); }
      }}>
        <label>{t("Invoice title", "Название счёта")}<input name="title" required maxLength={120} defaultValue={initial?.title} placeholder={t("e.g. Studio retainer", "Например, услуги студии")}/></label>
        <div className="field-grid">
          <label>{t("Amount (ZEC)", "Сумма (ZEC)")}<input name="amount" required inputMode="decimal" defaultValue={initial?.amount} placeholder="0.00" pattern="[0-9]{1,8}(\.[0-9]{1,8})?"/></label>
          <label>{t("Expires in", "Срок действия")}<select name="hours" defaultValue="72"><option value="1">{t("1 hour", "1 час")}</option><option value="24">{t("24 hours", "24 часа")}</option><option value="72">{t("3 days", "3 дня")}</option><option value="168">{t("7 days", "7 дней")}</option></select></label>
        </div>
        <label>{t("Displayed recipient", "Получатель в счёте")}<input name="recipient" required maxLength={120} defaultValue={t("Studio North", "Студия North")}/></label>
        {mode === "testnet" && <label>{t("Fresh shielded Testnet address", "Новый защищённый Testnet-адрес")}<input name="address" required maxLength={512} autoComplete="off" placeholder="utest1… / ztestsapling1…"/><small>{t("The receiving address must be tracked by the configured watch-only wallet.", "Адрес должен отслеживаться настроенным кошельком для просмотра.")}</small></label>}
        <label>{t("Private description", "Закрытое описание")}<textarea name="description" maxLength={500} rows={2} placeholder={t("Optional, visible only to you", "Необязательно, видно только вам")}/></label>
        {error && <p className="error" role="alert">{error}</p>}
        <Button type="submit" variant="solid" disabled={busy}><Link2 size={16}/>{busy ? t("Creating…", "Создаём…") : t("Create payment link", "Создать ссылку")}</Button>
      </form>
    </section>
    <section className="surface form-card invoice-preview">
      {created ? <>
        <span className="icon-box gold"><CheckCircle2 size={20}/></span>
        <h2>{created.title}</h2><p>{displayAmount(created.amount, 2)} ZEC · {created.mode === "demo" ? "Demo" : "Testnet"}</p>
        <Qr value={created.uri || link} label={t("Payment QR code", "QR-код оплаты")}/>
        <div className="action-row"><Button onClick={() => copy(link).then(() => notify(t("Link copied", "Ссылка скопирована")), e => notify(e.message, true))}><Copy size={15}/>{t("Copy link", "Копировать")}</Button>
          <Link className={buttonClass("solid")} href={`/checkout/${created.public_id}`}>{t("Open checkout", "Открыть оплату")} <ArrowUpRight size={15}/></Link></div>
        <a className="text-link" href={`mailto:?subject=${encodeURIComponent(t("ShieldPay invoice", "Счёт ShieldPay"))}&body=${encodeURIComponent(link)}`}>{t("Share by email", "Поделиться по почте")}</a>
      </> : <Empty title={t("Your payment link will appear here", "Здесь появится ссылка на оплату")} description={t("Each invoice includes a shareable checkout and a QR code.", "У каждого счёта есть страница оплаты и QR-код.")}/>}
    </section>
  </div>;
}

export function InvoiceTable({ invoices, t, notify, filter = "", refresh }: {
  invoices: Invoice[]; t: Translate; notify: Notify; filter?: string; refresh: () => Promise<void>;
}) {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState("");
  const filtered = invoices.filter(row => (!status || row.status === status) &&
    `${row.title} ${row.recipient}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="surface transactions-card">
    <div className="panel-heading"><div><h2>{t("Invoices", "Счета")}</h2><p>{t("Share links, check settlement and download receipts.", "Делитесь ссылками, проверяйте оплату и скачивайте квитанции.")}</p></div>
      <select value={status} onChange={e => setStatus(e.target.value)} aria-label={t("Invoice status", "Статус счёта")}>
        <option value="">{t("All statuses", "Все статусы")}</option>
        {[["Pending","Ожидает"],["Confirming","Подтверждается"],["Paid","Оплачен"],["Underpaid","Недоплата"],["Overpaid","Переплата"],["Expired","Истёк"]].map(([state, ru]) => <option key={state} value={state}>{t(state, ru)}</option>)}
      </select>
    </div>
    {!filtered.length ? <Empty title={t("No matching invoices", "Счета не найдены")}/> : <div className="table-wrap"><table><thead>
      <tr><th>{t("Reference", "Счёт")}</th><th>{t("Amount", "Сумма")}</th><th>{t("Status", "Статус")}</th><th>{t("Expires", "Действует до")}</th><th>{t("Actions", "Действия")}</th></tr></thead>
      <tbody>{filtered.map(row => <tr key={row.public_id}><td><strong>{row.title}</strong><small>{row.recipient}</small></td><td>{displayAmount(row.amount, 2)} ZEC</td><td><Status value={row.status} t={t}/></td><td>{date(row.expires)}</td><td>
        <div className="action-row compact"><Link href={`/checkout/${row.public_id}`} className="text-link">{t("Checkout", "Оплата")} <ArrowUpRight size={13}/></Link>
          <button title={t("Copy payment link", "Копировать ссылку")} aria-label={t("Copy payment link", "Копировать ссылку")} className="small-button" onClick={() =>
            copy(`${window.location.origin}/checkout/${row.public_id}`).then(() => notify(t("Link copied", "Ссылка скопирована")), e => notify(e.message, true))}><Copy size={15}/></button>
          {row.mode === "testnet" && <Button disabled={!!pending} onClick={async () => {
            setPending(row.public_id);
            try { await api(`checkout/${row.public_id}/refresh`, {}); await refresh(); notify(t("Wallet status updated", "Статус обновлён")); }
            catch (e) { notify((e as Error).message, true); } finally { setPending(""); }
          }}>{pending === row.public_id ? "…" : t("Check wallet", "Проверить")}</Button>}
          {["Paid","Overpaid"].includes(row.status) && <a className="text-link" href={`/api/invoices/${row.id}/receipt`}>PDF</a>}
        </div></td></tr>)}</tbody></table></div>}
  </section>;
}

export function Checkout({ token, t, notify }: { token: string; t: Translate; notify: Notify }) {
  const [invoice, setInvoice] = useState<Invoice>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const [outcome, setOutcome] = useState("exact");
  const [observed, setObserved] = useState(false);
  const updating = useRef(false);
  const revision = useRef(0);
  useEffect(() => {
    let active = true;
    const storageKey = `shieldpay-demo-event:${token}`;
    const saved = sessionStorage.getItem(storageKey);
    if (saved) { setKey(saved); setObserved(true); }
    const update = () => {
      if (updating.current) return;
      const current = ++revision.current;
      return api<Invoice>(`checkout/${token}`).then(data => {
        if (active && current === revision.current) { setInvoice(data); setError(""); }
      }, failure => { if (active && current === revision.current) setError(failure.message); });
    };
    void update();
    const timer = setInterval(update, 6500);
    return () => { active = false; clearInterval(timer); };
  }, [token]);

  const simulate = async (stage: "observe" | "confirm") => {
    setBusy(true); updating.current = true; revision.current++;
    const current = key || crypto.randomUUID();
    const storageKey = `shieldpay-demo-event:${token}`;
    setKey(current);
    try {
      setInvoice(await api(`checkout/${token}/simulate`, { outcome, stage, key: current }));
      setObserved(stage === "observe");
      if (stage === "observe") sessionStorage.setItem(storageKey, current);
      else { sessionStorage.removeItem(storageKey); setKey(""); }
      notify(stage === "observe" ? t("Demo payment detected", "Демо-платёж обнаружен") : t("Demo payment confirmed", "Демо-платёж подтверждён"));
    } catch (failure) { notify((failure as Error).message, true); }
    finally { updating.current = false; setBusy(false); }
  };
  return <main className="public-page">
    <Link href="/" aria-label="ShieldPay home"><Brand/></Link>
    <section className="surface public-card">
      {error && !invoice ? <Empty title={t("Checkout unavailable", "Оплата недоступна")} description={error}/> : !invoice ? <div className="skeleton" style={{height:220}}/> : <>
        <div className="panel-heading"><span className="mode-pill"><i/>{invoice.mode === "demo" ? "Demo Mode" : "Zcash Testnet"}</span><Status value={invoice.status} t={t}/></div>
        <div className="checkout-heading"><span className="icon-box gold"><ArrowDownLeft size={21}/></span><h1>{invoice.title}</h1><p>{invoice.recipient}</p>
          <strong>{displayAmount(invoice.amount, 2)} <small>ZEC</small></strong></div>
        <dl className="checkout-details"><div><dt>{t("Received", "Получено")}</dt><dd>{invoice.received} ZEC</dd></div>
          <div><dt>{t("Confirming", "Подтверждается")}</dt><dd>{invoice.pending} ZEC</dd></div>
          <div><dt>{t("Expires", "Действует до")}</dt><dd>{date(invoice.expires)}</dd></div></dl>
        {invoice.mode === "demo" ? <div className="checkout-controls">
          <p className="callout"><ShieldCheck size={18}/>{t("Demo payments are simulated. No funds are transferred.", "Демо-платежи симулируются. Средства не переводятся.")}</p>
          {observed && invoice.status === "Confirming" ? <Button variant="solid" onClick={() => simulate("confirm")} disabled={busy}>{t("Confirm demo payment", "Подтвердить демо-платёж")}</Button>
            : invoice.can_pay && invoice.pending === "0" && <><select aria-label={t("Demo payment scenario", "Сценарий оплаты")} value={outcome} onChange={e => setOutcome(e.target.value)}>
              <option value="exact">{t("Exact amount", "Точная сумма")}</option><option value="partial">{t("Partial payment", "Частичная оплата")}</option><option value="over">{t("Overpayment", "Переплата")}</option></select>
              <Button variant="solid" onClick={() => simulate("observe")} disabled={busy}>{t("Simulate payment", "Симулировать оплату")}</Button></>}
        </div> : <div className="checkout-controls">
          {invoice.uri && <><Qr value={invoice.uri} label={t("ZIP-321 payment QR", "QR-код ZIP-321")}/><a href={invoice.uri} className={buttonClass("solid")}>{t("Open in Zcash wallet", "Открыть в Zcash-кошельке")} <ArrowUpRight size={16}/></a>
            <Button onClick={() => copy(invoice.uri!).then(() => notify(t("Wallet URI copied", "Запрос кошелька скопирован")), e => notify(e.message, true))}><Copy size={15}/> {t("Copy wallet request", "Копировать запрос")}</Button>
            <p className="muted">{t("Confirm the amount and fee in your Testnet wallet.", "Подтвердите сумму и комиссию в Testnet-кошельке.")}</p></>}
          <Button disabled={busy} onClick={async () => {
            setBusy(true); updating.current = true; revision.current++;
            try { setInvoice(await api(`checkout/${token}/refresh`, {})); notify(t("Wallet status updated", "Статус обновлён")); }
            catch (failure) { notify((failure as Error).message, true); } finally { updating.current = false; setBusy(false); }
          }}>{busy ? t("Checking…", "Проверяем…") : t("Check Testnet status", "Проверить Testnet")}</Button>
        </div>}
      </>}
    </section>
    <Link className="text-link" href="/"><ArrowLeft size={14}/>{t("Back to ShieldPay", "Вернуться в ShieldPay")}</Link>
  </main>;
}
