"use client";

import { useEffect, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Mode, type Translate } from "@/lib/api";
import { interfaceLocale } from "@/lib/locale";
import { Button } from "./ui/button";

type Rates = {rates: Record<string, string>; status: "demo" | "live" | "stale"; source: string; updated: number | null; kzt_reference_date?: string};
type History = {source: string; status: Rates["status"]; points: {date: string; price: number}[]};
const currencies = ["ZEC", "KZT", "USD", "EUR"];

export function RatesPanel({ mode, t }: { mode: Mode; t: Translate }) {
  const [market, setMarket] = useState(mode === "testnet");
  const [rates, setRates] = useState<Rates>();
  const [chart, setChart] = useState<History>();
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [from, setFrom] = useState("ZEC");
  const [to, setTo] = useState("KZT");
  const [amount, setAmount] = useState("1");
  useEffect(() => {
    let alive = true;
    const query = `mode=${market ? "testnet" : "demo"}`;
    const update = () => api<Rates>(`rates?${query}`).then(value => {
      if (alive) { setRates(value); setError(""); }
    }, failure => { if (alive) { setRates(undefined); setError(failure.message); } });
    const history = () => api<History>(`rates/history?${query}`).then(value => {
      if (alive) { setChart(value); setHistoryError(""); }
    }, failure => { if (alive) { setChart(undefined); setHistoryError(failure.message); } });
    void update(); void history();
    const pricesTimer = setInterval(update, 120000);
    const chartTimer = setInterval(history, 900000);
    return () => { alive = false; clearInterval(pricesTimer); clearInterval(chartTimer); };
  }, [market]);
  const estimate = rates && amount !== "" ? (Number(amount) / Number(rates.rates[from])) * Number(rates.rates[to]) : NaN;
  const statusText = (status: Rates["status"]) => status === "demo" ? t("Illustrative", "Иллюстративные") :
    status === "stale" ? t("Stale", "Устаревшие") : t("Current reference", "Текущий ориентир");
  return <section className="surface form-card">
    <div className="panel-heading"><h2>{t("Exchange rates", "Курсы валют")}</h2>
      {mode === "demo" && <Button aria-pressed={market} onClick={() => {
        setRates(undefined); setChart(undefined); setError(""); setHistoryError(""); setMarket(!market);
      }}>{market ? t("Show Demo rates", "Показать демо-курсы") : t("Show market rates", "Показать рыночные курсы")}</Button>}</div>
    {error ? <p className="error" role="alert">{error}</p> : !rates ? <div className="skeleton" style={{height: 72}}/> : <>
      <p>{rates.source} · {statusText(rates.status)} {rates.updated && `· ${new Date(rates.updated * 1000).toLocaleString(interfaceLocale())}`}</p>
      {rates.kzt_reference_date && <p>{t("KZT reference date", "Дата справочного курса KZT")} · {rates.kzt_reference_date}</p>}
      <div className="action-row">
        <label>{t("Amount", "Сумма")}<input type="number" min="0" step="any" value={amount} onChange={e => setAmount(e.target.value)}/></label>
        <label>{t("From currency", "Исходная валюта")}<select value={from} onChange={e => setFrom(e.target.value)}>{currencies.map(code => <option key={code}>{code}</option>)}</select></label>
        <label>{t("To currency", "Целевая валюта")}<select value={to} onChange={e => setTo(e.target.value)}>{currencies.map(code => <option key={code}>{code}</option>)}</select></label>
      </div>
      <output aria-live="polite">{Number.isFinite(estimate) && estimate >= 0 ?
        `${estimate.toLocaleString(interfaceLocale(), {maximumFractionDigits: to === "ZEC" ? 8 : 2})} ${to}` : "—"}</output>
      {mode === "demo" && market && <p>{t("Demo invoices still use illustrative rates.", "В демо-счетах действуют иллюстративные курсы.")}</p>}
    </>}
    {chart ? <>
      <p>{t("ZEC price in USD", "Цена ZEC в USD")} · {chart.source} · {statusText(chart.status)}</p>
      <div className="chart-frame" role="group" aria-label={t("ZEC price chart", "График цены ZEC")}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{width:540,height:220}}>
          <LineChart data={chart.points} margin={{top:8,right:18,bottom:0,left:0}}>
            <XAxis dataKey="date" minTickGap={24}/>
            <YAxis width={70} domain={["auto","auto"]}/>
            <Tooltip contentStyle={{background:"var(--surface)", color:"var(--text)"}}/>
            <Line name="USD" dataKey="price" stroke="var(--gold-text)" strokeWidth={2} isAnimationActive={false}/>
          </LineChart>
        </ResponsiveContainer>
      </div>
    </> : historyError && <p className="error" role="alert">{historyError}</p>}
  </section>;
}
