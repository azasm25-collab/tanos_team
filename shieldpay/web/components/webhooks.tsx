"use client";

import { useCallback, useEffect, useState } from "react";
import { api, copy, type Translate } from "@/lib/api";
import { Empty } from "./shared";
import { Button } from "./ui/button";

type Endpoint = { id: string; url: string; enabled: boolean };
type Delivery = { id: string; event_id: string; url: string; attempts: number; delivered: boolean; last_status: number | null };

export function Webhooks({ t, notify }: {t: Translate; notify: (message: string, error?: boolean) => void}) {
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const [registered, history] = await Promise.all([api<Endpoint[]>("webhooks"), api<Delivery[]>("webhook-deliveries")]);
      setEndpoints(registered); setDeliveries(history);
    } catch (error) { notify((error as Error).message, true); }
  }, [notify]);
  useEffect(() => { void refresh(); }, [refresh]);
  return <section className="surface form-card">
    <div className="panel-heading"><h2>Webhooks</h2><Button onClick={refresh}>{t("Refresh", "Обновить")}</Button></div>
    <p>{t("Subscribe to signed invoice status events at a server-approved HTTPS destination.", "Подпишитесь на события статусов счетов с подписью. HTTPS-адрес должен быть разрешён на сервере.")}</p>
    <form onSubmit={async e => {
      e.preventDefault(); setBusy(true);
      const form = e.currentTarget;
      try {
        const result = await api<{secret: string}>("webhooks", {url:new FormData(form).get("url")});
        setSecret(result.secret); form.reset(); await refresh();
      } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
    }} className="inline-form">
      <label>{t("Destination URL", "Адрес получателя")}<input type="url" name="url" maxLength={500} required placeholder="https://example.com/shieldpay"/></label>
      <Button type="submit" disabled={busy}>{t("Register webhook", "Подключить webhook")}</Button>
    </form>
    {secret && <div className="revealed">
      <input type="text" readOnly aria-label={t("One-time signing secret", "Ключ подписи показывается один раз")} value={secret}/>
      <Button onClick={() => copy(secret).then(() => notify(t("Copied to clipboard", "Скопировано")), error => notify(error.message, true))}>{t("Copy", "Копировать")}</Button>
    </div>}
    {endpoints.map(item => <div className="list-row" key={item.id}><strong className="break-url">{item.url}</strong>
      {item.enabled ? <Button onClick={async () => {
        try { await api(`webhooks/${item.id}/disable`, {}); await refresh(); }
        catch (error) { notify((error as Error).message, true); }
      }}>{t("Disable", "Отключить")}</Button> : <span>{t("Disabled", "Отключён")}</span>}
    </div>)}
    <h2>{t("Delivery history", "История доставки")}</h2>
    {deliveries.length === 0 && <Empty title={t("No webhook deliveries yet", "Доставок webhook пока нет")}/>}
    {deliveries.map(item => <div className="list-row" key={item.id}><div><strong className="break-url">{item.url}</strong><small>{item.event_id}</small></div>
      <span>{item.delivered ? t("Delivered", "Доставлено") : item.attempts >= 5 ? t("Failed", "Ошибка") : t("Pending", "Ожидает")}
        {" · "}{item.attempts}{item.last_status !== null ? ` · HTTP ${item.last_status}` : ""}</span></div>)}
  </section>;
}
