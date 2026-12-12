"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownLeft, ArrowUpRight, CircleDollarSign, Clock3, FileText, TrendingUp, Wallet } from "lucide-react";
import Link from "next/link";
import { date, displayAmount, type Transaction, type Translate, type Workspace, type Mode } from "@/lib/api";
import { Empty, Status } from "./shared";
import { buttonClass } from "./ui/button";

export function Activity({ rows, t, showCategory = true }: { rows: Transaction[]; t: Translate; showCategory?: boolean }) {
  if (!rows.length) return <Empty title={t("No transactions found", "Операции не найдены")} description={t("New payment activity will appear here.", "Здесь появятся новые платежи.")}/>;
  return <div className="table-wrap"><table><thead><tr>
    <th>{t("Transaction", "Операция")}</th>{showCategory && <th>{t("Category", "Категория")}</th>}
    <th>{t("Date", "Дата")}</th><th>{t("Status", "Статус")}</th><th className="numeric">{t("Amount", "Сумма")}</th>
  </tr></thead><tbody>{rows.map(row => <tr key={row.id}><td><div className="tx-title">
    <span className={`tx-icon ${row.amount.startsWith("-") ? "outgoing" : "incoming"}`}>
      {row.amount.startsWith("-") ? <ArrowUpRight size={16}/> : <ArrowDownLeft size={16}/>}
    </span><div><strong>{row.title}</strong>{row.txid && <small title={row.txid}>{row.txid.slice(0, 12)}…{row.txid.slice(-6)}</small>}</div>
  </div></td>{showCategory && <td>{row.category}</td>}<td>{date(row.created)}</td><td><Status value={row.status} t={t}/></td>
    <td className="numeric"><strong className={row.amount.startsWith("-") ? "" : "credit"}>{row.amount.startsWith("-") ? "" : "+"}{displayAmount(row.amount, 2)} ZEC</strong></td>
  </tr>)}</tbody></table></div>;
}

export function Overview({ data, mode, days, setDays, t, analyticsOnly = false }: {
  data: Workspace; mode: Mode; days: number; setDays: (value: number) => void; t: Translate; analyticsOnly?: boolean;
}) {
  const summary = data.summary;
  const plot = summary.chart.map(row => ({ date: row.date, income: Number(row.income), expense: Number(row.expense) }));
  const stats = [
    { label: mode === "demo" ? t("Demo balance", "Демо-баланс") : t("Tracked receipts", "Учтённые поступления"), icon: Wallet, value: summary.balance, money: true,
      note: mode === "demo" ? `≈ ${Number(summary.conversions.USD).toLocaleString("en-US", { style: "currency", currency: "USD" })} USD` : t("Confirmed across invoices", "Подтверждено по счетам") },
    { label: t("Income", "Доходы"), icon: ArrowDownLeft, value: summary.received, money: true, note: t(`Last ${days} days`, `За ${days} дней`) },
    { label: t("Expenses", "Расходы"), icon: ArrowUpRight, value: summary.spent, money: true, note: mode === "demo" ? t(`Last ${days} days`, `За ${days} дней`) : t("Outgoing not tracked", "Исходящие не отслеживаются") },
    { label: t("Open invoices", "Открытые счета"), icon: FileText, value: String(summary.open), money: false,
      note: t(`${summary.confirming} confirming`, `${summary.confirming} подтверждается`) },
  ];
  return <>
    <div className="stats-grid">{stats.map(({label, icon: Icon, value, money, note}, index) => <div className="surface stat-card" key={label}>
      <div className="stat-label"><span>{label}</span><span className={`icon-box ${index === 0 ? "gold" : ""}`}><Icon size={17}/></span></div>
      <strong>{money ? displayAmount(value, 2) : value}{money && <small> ZEC</small>}</strong>
      <p>{note}</p>
    </div>)}</div>
    <div className="dashboard-grid">
      <section className="surface chart-card">
        <div className="panel-heading"><div><h2>{t("Cash flow", "Движение средств")}</h2><p>{t("Confirmed income and expenses", "Подтверждённые доходы и расходы")}</p></div>
          <label className="period"><Clock3 size={15}/><select aria-label={t("Analytics period", "Период аналитики")} value={days} onChange={e => setDays(Number(e.target.value))}>
            {[7, 30, 90].map(day => <option key={day} value={day}>{t(`Last ${day} days`, `За ${day} дней`)}</option>)}</select></label>
        </div>
        <div className="chart-legend"><span><i className="dot income" />{t("Income", "Доходы")}</span><span><i className="dot expense" />{t("Expenses", "Расходы")}</span></div>
        <div className="chart-frame" role="group" aria-label={t("Cash flow chart", "График движения средств")}>
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width: 540, height: 230}}>
            <AreaChart data={plot} margin={{ top: 10, left: -20, right: 10, bottom: 0 }}>
              <defs><linearGradient id="gold-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#F4B728" stopOpacity={.26}/><stop offset="100%" stopColor="#F4B728" stopOpacity={.02}/></linearGradient></defs>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4"/>
              <XAxis dataKey="date" tickFormatter={value => new Date(value + "T00:00:00Z").toLocaleDateString(undefined, { month:"short", day:"numeric", timeZone:"UTC" })}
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
      <section className="surface wallet-card">
        <span className="icon-box gold"><CircleDollarSign size={20}/></span>
        <h2>{t("Balance breakdown", "Оценка баланса")}</h2>
        <p>{t("Illustrative exchange rates", "Иллюстративные курсы")}</p>
        <div className="currency-list">{Object.entries(summary.conversions).map(([code, amount]) => <div key={code}>
          <span><i>{({ USD:"$", EUR:"€", KZT:"₸" })[code as "USD"]}</i> {code}</span>
          <strong>{Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
        </div>)}</div>
        <Link className="text-link" href="/app/wallet">{t("Open wallet", "Открыть кошелёк")} <ArrowUpRight size={15}/></Link>
      </section>
    </div>
    {!analyticsOnly ? <section className="surface transactions-card">
      <div className="panel-heading"><div><h2>{t("Recent activity", "Последние операции")}</h2><p>{t("Your latest movements in this workspace.", "Последние движения в этом пространстве.")}</p></div>
        <Link href="/app/transactions" className={buttonClass()}>{t("View all", "Смотреть все")} <ArrowUpRight size={14}/></Link>
      </div>
      <Activity rows={data.transactions.slice(0, 5)} t={t}/>
    </section> : <div><a className={buttonClass()} href={`/api/export.csv?mode=${mode}`}><TrendingUp size={16}/> {t("Export CSV", "Экспорт CSV")}</a></div>}
  </>;
}
