"use client";

import { interfaceLocale } from "@/lib/locale";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CircleDollarSign, Clock3, FileText, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { date, displayAmount, type DateRange, type Transaction, type Translate, type Workspace, type Mode } from "@/lib/api";
import { Empty, ReportButton, PageControls, Status, usePagination } from "./shared";
import { buttonClass } from "./ui/button";

export function Activity({ rows, t, showCategory = true }: { rows: Transaction[]; t: Translate; showCategory?: boolean }) {
  const page = usePagination(rows);
  if (!rows.length) return <Empty title={t("No transactions found", "Операции не найдены")} description={t("New payment activity will appear here.", "Здесь появятся новые платежи.")}/>;
  return <><div className="table-wrap"><table><thead><tr>
    <th>{t("Transaction", "Операция")}</th>{showCategory && <th>{t("Category", "Категория")}</th>}
    <th>{t("Date", "Дата")}</th><th>{t("Status", "Статус")}</th><th className="numeric">{t("Amount", "Сумма")}</th>
  </tr></thead><tbody>{page.rows.map(row => <tr key={row.id}><td><div className="tx-title">
    <span className={`tx-icon ${row.amount.startsWith("-") ? "outgoing" : "incoming"}`}>
      {row.amount.startsWith("-") ? <ArrowUpRight size={16}/> : <ArrowDownLeft size={16}/>}
    </span><div><strong>{row.title}</strong>{row.txid && <small title={row.txid}>{row.txid.slice(0, 12)}…{row.txid.slice(-6)}</small>}</div>
  </div></td>{showCategory && <td>{row.category}</td>}<td>{date(row.created)}</td><td><Status value={row.status} t={t}/></td>
    <td className="numeric"><strong className={row.amount.startsWith("-") ? "" : "credit"}>{row.amount.startsWith("-") ? "" : "+"}{displayAmount(row.amount, 2)} ZEC</strong></td>
  </tr>)}</tbody></table></div><PageControls {...page} t={t}/></>;
}

export function Overview({ data, mode, days, setDays, range, setRange, balanceHidden, canOpenWallet, t, analyticsOnly = false }: {
  data: Workspace; mode: Mode; days: number; setDays: (value: number) => void; t: Translate; analyticsOnly?: boolean;
  range?: DateRange; setRange: (value: DateRange) => void; balanceHidden: boolean; canOpenWallet: boolean;
}) {
  const summary = data.summary;
  const [dateError, setDateError] = useState("");
  const [widgets, setWidgets] = useState({ conversions: true, activity: true, calendar: true });
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("shieldpay-overview-widgets") ?? "{}");
      setWidgets({ conversions: saved.conversions !== false, activity: saved.activity !== false, calendar: saved.calendar !== false });
    } catch { /* Ignore invalid browser preferences. */ }
  }, []);
  const upcoming = data.invoices.filter(invoice => invoice.can_pay).sort((a, b) => a.expires - b.expires).slice(0, 10);
  const change = (value: number | null) => value === null ? t("No previous baseline", "Нет базы для сравнения") :
    `${new Intl.NumberFormat(interfaceLocale(), { style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1 }).format(value / 100)} ${t("vs previous period", "к предыдущему периоду", "алдыңғы кезеңмен салыстырғанда")}`;
  const plot = summary.chart.map(row => ({ date: row.date, income: Number(row.income), expense: Number(row.expense) }));
  const stats = [
    { label: mode === "demo" ? t("Demo balance", "Демо-баланс") : t("Tracked receipts", "Учтённые поступления"), icon: Wallet, value: summary.balance, money: true,
      note: mode === "demo" ? `≈ ${Number(summary.conversions.USD).toLocaleString(interfaceLocale(), { style: "currency", currency: "USD" })}` : t("Confirmed across invoices", "Подтверждено по счетам") },
    { label: t("Income", "Доходы"), icon: ArrowDownLeft, value: summary.received, money: true, note: change(summary.comparison.received) },
    { label: t("Expenses", "Расходы"), icon: ArrowUpRight, value: summary.spent, money: true, note: mode === "demo" ? change(summary.comparison.spent) : t("Outgoing not tracked", "Исходящие не отслеживаются") },
    { label: t("Open invoices", "Открытые счета"), icon: FileText, value: String(summary.open), money: false,
      note: `${summary.confirming.toLocaleString(interfaceLocale())} ${t("confirming", "подтверждается", "расталуда")}` },
  ];
  return <>
    {!analyticsOnly && <details className="dashboard-widgets surface">
      <summary>{t("Customize dashboard", "Настроить обзор")}</summary>
      <div className="action-row">{([["conversions",t("Balance breakdown", "Оценка баланса")],
        ["activity",t("Recent activity", "Последние операции")],["calendar",t("Financial calendar", "Финансовый календарь")]] as const).map(([key,label]) =>
        <label key={key} className="checkbox"><input type="checkbox" checked={widgets[key]} onChange={e => {
          const next = {...widgets,[key]:e.target.checked}; setWidgets(next); localStorage.setItem("shieldpay-overview-widgets", JSON.stringify(next));
        }}/>{label}</label>)}</div>
    </details>}
    <div className="stats-grid">{stats.map(({label, icon: Icon, value, money, note}, index) => <div className="surface stat-card" key={label}>
      <div className="stat-label"><span>{label}</span><span className={`icon-box ${index === 0 ? "gold" : ""}`}><Icon size={17}/></span></div>
      <strong>{index === 0 && balanceHidden ? "••••" : money ? displayAmount(value, 2) : value}{money && <small> ZEC</small>}</strong>
      {!(index === 0 && balanceHidden) && <p>{note}</p>}
    </div>)}</div>
    <div className={widgets.conversions || analyticsOnly ? "dashboard-grid" : "dashboard-grid single-column"}>
      <section className="surface chart-card">
        <div className="panel-heading"><div><h2>{t("Cash flow", "Движение средств")}</h2><p>{t("Confirmed income and expenses", "Подтверждённые доходы и расходы")}</p></div>
          <label className="period"><Clock3 size={15}/><select aria-label={t("Analytics period", "Период аналитики")} value={range ? "custom" : days} onChange={e => { setDateError(""); setDays(Number(e.target.value)); }}>
            {[[1,"24H"],[7,"7D"],[30,"30D"],[90,"90D"],[365,"1Y"]].map(([day, label]) => <option key={day} value={day}>{label}</option>)}
            {range && <option value="custom" disabled>{t("Custom", "Свой период")}</option>}</select></label>
        </div>
        <form className="action-row date-range" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const start = String(form.get("start")), end = String(form.get("end"));
          const span = Date.parse(end) - Date.parse(start);
          if (!Number.isFinite(span) || span < 0 || span >= 366 * 86400000) {
            setDateError(t("Choose up to 366 days with the end on or after the start.", "Выберите до 366 дней, дата окончания не может быть раньше начала."));
            return;
          }
          setDateError("");
          setRange({ start, end });
        }}>
          <label>{t("From (UTC)", "С (UTC)")}<input type="date" min="0001-01-01" max="9999-12-31" name="start" defaultValue={range?.start} required/></label>
          <label>{t("Through (UTC)", "По (UTC)")}<input type="date" min="0001-01-01" max="9999-12-31" name="end" defaultValue={range?.end} required/></label>
          <button type="submit" className={buttonClass()}>{t("Apply", "Применить")}</button>
        </form>
        {dateError && <p className="error" role="alert">{dateError}</p>}
        <div className="chart-legend"><span><i className="dot income" />{t("Income", "Доходы")}</span><span><i className="dot expense" />{t("Expenses", "Расходы")}</span></div>
        <div className="chart-frame" role="group" aria-label={t("Cash flow chart", "График движения средств")}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width: 540, height: 230}}>
            <AreaChart data={plot} margin={{ top: 10, left: -20, right: 10, bottom: 0 }}>
              <defs><linearGradient id="gold-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#F4B728" stopOpacity={.26}/><stop offset="100%" stopColor="#F4B728" stopOpacity={.02}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4"/>
              <XAxis dataKey="date" tickFormatter={(value: string) => value.includes("T") ?
                new Date(value).toLocaleTimeString(interfaceLocale(), { hour:"2-digit", minute:"2-digit", timeZone:"UTC" }) :
                new Date(value).toLocaleDateString(interfaceLocale(), { month:"short", day:"numeric", timeZone:"UTC" })}
                tick={{fill:"var(--muted)", fontSize:11}} tickMargin={12} minTickGap={25} axisLine={false} tickLine={false}/>
              <YAxis tick={{fill:"var(--muted)", fontSize:11}} axisLine={false} tickLine={false} tickCount={5}/>
              <Tooltip contentStyle={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:10, color:"var(--text)" }}
                formatter={value => [`${value} ZEC`]} />
              <Area name={t("Income", "Доходы")} dataKey="income" type="monotone" stroke="#F4B728" strokeWidth={2.4} fill="url(#gold-area)" isAnimationActive={false}/>
              <Area name={t("Expenses", "Расходы")} dataKey="expense" type="monotone" stroke="var(--plot-secondary)" strokeWidth={2}
                strokeDasharray="4 4" fill="transparent" isAnimationActive={false}/>
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>
      {(widgets.conversions || analyticsOnly) && <section className="surface wallet-card">
        <span className="icon-box gold"><CircleDollarSign size={20}/></span>
        <h2>{t("Balance breakdown", "Оценка баланса")}</h2>
        <p>{t("Illustrative exchange rates", "Иллюстративные курсы")}</p>
        <div className="currency-list">{Object.entries(summary.conversions).map(([code, amount]) => <div key={code}>
          <span><i>{({ USD:"$", EUR:"€", KZT:"₸" })[code as "USD"]}</i> {code}</span>
          <strong>{balanceHidden ? "••••" : Number(amount).toLocaleString(interfaceLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
        </div>)}</div>
        {canOpenWallet && <Link className="text-link" href="/app/wallet">{t("Open wallet", "Открыть кошелёк")} <ArrowUpRight size={15}/></Link>}
      </section>}
    </div>
    {(widgets.calendar || analyticsOnly) && <section className="surface form-card">
      <h2>{t("Financial calendar", "Финансовый календарь")}</h2>
      <p>{t("Upcoming invoice deadlines", "Ближайшие сроки оплаты")}</p>
      {upcoming.length ? upcoming.map(invoice => <div className="list-row" key={invoice.public_id}>
        <Link className="text-link" href={`/checkout/${invoice.public_id}`}>{invoice.title}</Link>
        <time dateTime={new Date(invoice.expires * 1000).toISOString()}>{date(invoice.expires)}</time>
      </div>) : <Empty title={t("No upcoming deadlines", "Ближайших сроков оплаты нет")}/>}
    </section>}
    {!analyticsOnly ? widgets.activity && <section className="surface transactions-card">
      <div className="panel-heading"><div><h2>{t("Recent activity", "Последние операции")}</h2><p>{t("Your latest movements in this workspace.", "Последние движения в этом пространстве.")}</p></div>
        <Link href="/app/transactions" className={buttonClass()}>{t("View all", "Смотреть все")} <ArrowUpRight size={14}/></Link>
      </div>
      <Activity rows={data.transactions.slice(0, 5)} t={t}/>
    </section> : <>
      <section className="surface form-card">
        <h2>{t("Period metrics", "Показатели за период")}</h2>
        <div className="list-row"><span>{t("Average confirmed payment", "Средний подтверждённый платёж")}</span><strong>{summary.average_payment === null ? "—" : `${displayAmount(summary.average_payment, 2)} ZEC`}</strong></div>
        <div className="list-row"><span>{t("Invoice conversion by creation date", "Конверсия счетов по дате создания")}</span><strong>{summary.conversion === null ? "—" : `${summary.conversion}%`}</strong></div>
        <div className="action-row">{Object.entries(summary.statuses).map(([value, count]) => <span key={value}><Status value={value} t={t}/> {count}</span>)}</div>
        <div className="list-row"><span>{t("30-day revenue forecast", "Прогноз доходов на 30 дней")}</span><strong>{displayAmount(summary.forecast, 2)} ZEC</strong></div>
        <p>{t("Confirmed income divided by the length of the selected period, multiplied by 30 days.", "Подтверждённые доходы делятся на длительность выбранного периода и умножаются на 30 дней.")}</p>
      </section>
      <div className="split-grid">{Object.entries(summary.breakdown).map(([key, entries]) => <section className="surface form-card" key={key}>
        <h2>{key === "store_id" ? t("Stores", "Магазины") : t("Customers", "Клиенты")}</h2>
        {entries.length ? entries.map((item, index) => <div className="list-row" key={index}><span>{item.name} · {item.count}</span><strong>{item.received} ZEC</strong></div>) :
          <Empty title={t("No invoices for this period", "За этот период счетов нет")}/>}
      </section>)}</div>
      <section className="surface form-card">
        <h2>{t("Settled product units", "Проданные единицы товаров")}</h2>
        {summary.product_sales.length ? summary.product_sales.map(product => <div key={product.id} className="list-row">
          <strong>{product.name}</strong><span>{product.units}</span></div>) :
          <Empty title={t("No completed catalog orders for this period", "За этот период нет оплаченных заказов из каталога")}/>}
      </section>
      <div className="action-row">{[["csv","CSV"],["xlsx","Excel"],["pdf","PDF"]].map(([extension, format]) =>
        <ReportButton key={extension} path={`export.${extension}?${new URLSearchParams({mode,days:String(days),...range})}`}><TrendingUp size={16}/> {t("Export", "Экспорт")} {format}</ReportButton>)}</div>
    </>}
  </>;
}
