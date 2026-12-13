"use client";

import { interfaceLocale } from "@/lib/locale";

import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Receipt, Volume2 } from "lucide-react";
import { displayAmount, type Invoice, type Mode, type Translate } from "@/lib/api";
import { Checkout, InvoiceForm, InvoiceTable } from "./invoice";
import { Button, buttonClass } from "./ui/button";

export function Pos({ invoices, mode, t, notify, refresh }: {
  invoices: Invoice[]; mode: Mode; t: Translate; notify: (message: string, error?: boolean) => void; refresh: () => Promise<void>;
}) {
  const terminal = useRef<HTMLDivElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const status = useRef("");
  const [payment, setPayment] = useState<Invoice>();
  const [sound, setSound] = useState(false);
  const [shift, setShift] = useState(() => new Date().setHours(0, 0, 0, 0) / 1000);
  const [fullscreen, setFullscreen] = useState(false);
  const rows = invoices.filter(invoice => invoice.pos);
  const today = rows.filter(invoice => invoice.created >= shift);
  const settled = today.filter(invoice => ["Paid", "Overpaid"].includes(invoice.status));
  const received = settled.reduce((total, item) => total + Number(item.received), 0);

  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === terminal.current);
    document.addEventListener("fullscreenchange", change);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      if (audio.current) void audio.current.close().catch(() => {});
    };
  }, []);

  const updated = useCallback((invoice: Invoice) => {
    if (invoice.status === status.current) return;
    status.current = invoice.status;
    setPayment(previous => previous?.public_id === invoice.public_id ? {...previous, ...invoice} : previous);
    void refresh();
    if (sound && audio.current?.state === "running" && ["Paid", "Overpaid"].includes(invoice.status)) {
      const oscillator = audio.current.createOscillator();
      const gain = audio.current.createGain();
      const time = audio.current.currentTime;
      gain.gain.setValueAtTime(0.12, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.35);
      oscillator.frequency.value = 740;
      oscillator.connect(gain).connect(audio.current.destination);
      oscillator.start(time); oscillator.stop(time + 0.35);
    }
  }, [refresh, sound]);

  return <div ref={terminal} className="pos-terminal">
    <section className="surface form-card">
      <div className="panel-heading"><div><h2>{t("Register", "Касса")}</h2><p>{mode === "demo" ? "Demo Mode" : "Zcash Testnet"}</p></div>
        <div className="action-row">
          {typeof document !== "undefined" && document.fullscreenEnabled && <Button aria-pressed={fullscreen}
            onClick={() => {
              const operation = fullscreen ? document.exitFullscreen() : terminal.current?.requestFullscreen();
              operation?.catch(error => notify(error.message, true));
            }}><Maximize size={16}/>{t("Full screen", "Во весь экран")}</Button>}
          <Button aria-pressed={sound} onClick={async () => {
            if (sound) { setSound(false); return; }
            try {
              audio.current ??= new AudioContext();
              await audio.current.resume(); setSound(true);
            } catch (failure) { notify((failure as Error).message, true); }
          }}><Volume2 size={16}/>{t("Payment sound", "Звук оплаты")}</Button>
        </div>
      </div>
      {payment ? <><Checkout token={payment.public_id} t={t} notify={notify} onUpdate={updated} embedded/>
        <div className="action-row">
          {["Paid", "Overpaid"].includes(payment.status) && <a className={buttonClass()} href={`/api/invoices/${payment.id}/receipt`}><Receipt size={16}/>{t("Download receipt", "Скачать квитанцию")}</a>}
          <Button variant="solid" onClick={() => { setPayment(undefined); status.current = ""; }}>{t("Next payment", "Следующий платёж")}</Button>
        </div></> : <InvoiceForm mode={mode} t={t} notify={notify} refresh={refresh} pos onCreated={invoice => {
          status.current = invoice.status; setPayment(invoice);
        }}/>}
    </section>
    <section className="surface form-card">
      <h2>{t("Shift summary", "Отчёт за смену")}</h2>
      <p>{new Date(shift * 1000).toLocaleString(interfaceLocale())} · {today.length} {t("invoices", "счетов")} · {settled.length} {t("settled", "оплачено")} · {displayAmount(received.toFixed(8).replace(/0+$/, "").replace(/\.$/, ""), 2)} ZEC</p>
      <Button onClick={() => setShift(Math.floor(Date.now() / 1000))}>{t("Start new shift", "Начать смену")}</Button>
    </section>
    <InvoiceTable invoices={rows} t={t} notify={notify} refresh={refresh}/>
  </div>;
}
