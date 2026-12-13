"use client";

import { interfaceLocale } from "@/lib/locale";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { api, type Mode, type Translate } from "@/lib/api";
import { Status } from "./shared";
import { Button } from "./ui/button";

type Notice = { id: string; title: string; status: string; created: number; read: boolean; public_id: string | null };

export function Notifications({ mode, t }: {mode: Mode; t: Translate}) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setItems(await api<Notice[]>(`notifications?mode=${mode}&offset=${offset}`)); setError("");
    } catch (failure) { setError((failure as Error).message); }
  }, [mode, offset]);
  useEffect(() => {
    void load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [load]);
  return <div className="notice-wrap" onKeyDown={event => { if (event.key === "Escape") setOpen(false); }}>
    <Button variant="ghost" className="icon-button" aria-expanded={open} aria-label={t("Notifications", "Уведомления")}
      onClick={() => { setOpen(!open); if (!open) void load(); }}><Bell size={18}/>{items.some(item => !item.read) && <i/>}</Button>
    {open && <section className="surface notice-menu" aria-label={t("Notifications", "Уведомления")}>
      <div className="panel-heading"><strong>{t("Notifications", "Уведомления")}</strong>
        {items.some(item => !item.read) && <Button disabled={busy} onClick={async () => {
          setBusy(true);
          try { await api("notifications/read", {mode, offset}); await load(); }
          catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
        }}>{t("Mark all read", "Прочитать все")}</Button>}</div>
      {error && <p className="error" role="alert">{error}</p>}
      {!items.length && !error && <p>{t("No new notifications", "Новых уведомлений нет")}</p>}
      {items.map(item => <div className={`notice-item ${item.read ? "" : "notice-unread"}`} key={item.id}>
        {item.public_id ? <Link href={`/checkout/${item.public_id}`} onClick={() => setOpen(false)}>{item.title}</Link> :
          item.status === "Reminder" ? <Link href="/app/automation" onClick={() => setOpen(false)}>{item.title}</Link> : <strong>{t("Successful sign-in", "Успешный вход")}</strong>}
        {item.status !== "Sign-in" && (item.status === "Reminder" ? <span>{t("Reminder due", "Пора выставить счёт")}</span> : item.status === "Expiring" ? <span>{t("Expires soon", "Скоро истечёт")}</span> : <Status value={item.status} t={t}/>)}
        <small>{new Date(item.created * 1000).toLocaleString(interfaceLocale())}</small>
        {!item.read && <Button disabled={busy} onClick={async () => {
          setBusy(true);
          try { await api("notifications/read", {mode, offset, id: item.id}); await load(); }
          catch (failure) { setError((failure as Error).message); }
          finally { setBusy(false); }
        }}>{t("Mark read", "Отметить прочитанным", "Оқылған деп белгілеу")}</Button>}
      </div>)}
      {(offset > 0 || items.length === 50) && <div className="action-row">
        <Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>{t("Previous", "Назад")}</Button>
        <Button disabled={items.length < 50 || offset >= 5000} onClick={() => setOffset(offset + 50)}>{t("Next", "Далее")}</Button>
      </div>}
    </section>}
  </div>;
}
