"use client";

import { useEffect, useState } from "react";
import { api, date, type Translate } from "@/lib/api";
import { Button } from "./ui/button";

type Settings = {
  email_configured: boolean; telegram_configured: boolean; push_public_key: string | null;
  email: boolean; telegram: boolean; report_hour: number | null;
  subscriptions: {id: string; created: number}[];
  deliveries: {channel: string; kind: string; mode: string | null; status: string; created: number}[];
};

export function NotificationSettings({ t }: { t: Translate }) {
  const [data, setData] = useState<Settings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const pushSupported = typeof window !== "undefined" && window.isSecureContext &&
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const load = () => api<Settings>("notification-settings").then(setData);

  useEffect(() => { void load().catch(failure => setError(failure.message)); }, []);

  async function action(work: () => Promise<unknown>) {
    setBusy(true); setError(""); setSaved(false);
    try { await work(); await load(); setSaved(true); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function enablePush(publicKey: string) {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      throw new Error(t("Allow notifications in your browser settings.", "Разрешите уведомления в настройках браузера.", "Браузер параметрлерінде хабарландыруларға рұқсат беріңіз."));
    }
    const registration = await navigator.serviceWorker.register("/sw.js");
    const ready = registration.active ? registration : await navigator.serviceWorker.ready;
    const previous = await ready.pushManager.getSubscription();
    const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), character => character.charCodeAt(0));
    const subscription = previous ?? await ready.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
    try { await api("notification-settings/push", {...subscription.toJSON(), locale: document.documentElement.lang}); }
    catch (failure) {
      if (!previous) await subscription.unsubscribe();
      throw failure;
    }
  }

  async function removePush(id: string) {
    await api(`notification-settings/push/${id}`, undefined, {}, "DELETE");
    if (!pushSupported) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subscription.endpoint));
    const actual = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
    if (actual === id) await subscription.unsubscribe();
  }

  const states: Record<string, string> = {
    pending: t("Pending", "Ожидает", "Күтілуде"),
    delivered: t("Accepted by provider", "Принято провайдером", "Провайдер қабылдады"),
    failed: t("Delivery failed", "Ошибка доставки", "Жеткізу қатесі"),
  };
  const kinds: Record<string, string> = {
    Paid: t("Paid", "Оплачен"), Underpaid: t("Underpaid", "Недоплата"), Overpaid: t("Overpaid", "Переплата"),
    Expiring: t("Expires soon", "Скоро истечёт", "Мерзімі жақында аяқталады"),
    Reminder: t("Scheduled invoice reminder", "Напоминание по расписанию", "Шот кестесі туралы еске салғыш"),
    Report: t("Daily report", "Ежедневный отчёт", "Күнделікті есеп"),
  };

  return <section className="surface form-card max-form">
    <h2>{t("Notification channels", "Каналы уведомлений", "Хабарландыру арналары")}</h2>
    <p>{t("These channels follow your own workspace. Demo notifications are labeled separately.", "Эти каналы относятся к вашему собственному пространству. Демо-уведомления обозначены отдельно.", "Бұл арналар жеке жұмыс кеңістігіңізге арналған. Демо хабарландырулар бөлек белгіленеді.")}</p>
    {error && <p role="alert" className="callout error">{error}</p>}
    {saved && <p role="status">{t("Notification settings updated.", "Настройки уведомлений обновлены.", "Хабарландыру параметрлері жаңартылды.")}</p>}
    {data && <>
      <form key={JSON.stringify([data.email, data.telegram, data.report_hour])} onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const hour = fields.get("report_hour");
        void action(() => api("notification-settings", {
          email: fields.has("email"), telegram: fields.has("telegram"),
          report_hour: hour === null || hour === "" ? null : Number(hour),
          locale: document.documentElement.lang,
        }, {}, "PUT"));
      }}>
        <label><input type="checkbox" name="email" defaultChecked={data.email && data.email_configured} disabled={!data.email_configured || busy}/>
          {t("Email payment notifications", "Уведомления об оплате по почте", "Төлем туралы email хабарландырулары")}</label>
        {!data.email_configured && <p>{t("Email unavailable. Ask the operator to configure SHIELDPAY_SMTP_HOST and SHIELDPAY_SMTP_FROM.", "Почта недоступна. Попросите оператора настроить SHIELDPAY_SMTP_HOST и SHIELDPAY_SMTP_FROM.", "Email қолжетімсіз. Оператордан SHIELDPAY_SMTP_HOST және SHIELDPAY_SMTP_FROM параметрлерін реттеуді сұраңыз.")}</p>}
        <label>{t("Daily email report (UTC hour)", "Ежедневный отчёт по почте (час UTC)", "Күнделікті email есебі (UTC сағаты)")}
          <select name="report_hour" defaultValue={data.report_hour ?? ""} disabled={!data.email_configured || busy}>
            <option value="">{t("Off", "Выключено", "Өшірулі")}</option>
            {Array.from({length: 24}, (_, hour) => <option key={hour} value={hour}>{String(hour).padStart(2, "0")}:00 UTC</option>)}
          </select></label>
        <label><input type="checkbox" name="telegram" defaultChecked={data.telegram && data.telegram_configured} disabled={!data.telegram_configured || busy}/>
          {t("Telegram payment notifications", "Уведомления об оплате в Telegram", "Төлем туралы Telegram хабарландырулары")}</label>
        {!data.telegram_configured && <p>{t("Telegram unavailable. Start the operator’s bot and ask the operator to map your email to your chat.", "Telegram недоступен. Запустите бота оператора и попросите привязать вашу почту к чату.", "Telegram қолжетімсіз. Оператордың ботын іске қосып, поштаңызды чатқа байланыстыруды сұраңыз.")}</p>}
        <Button type="submit" disabled={busy || (!data.email_configured && !data.telegram_configured)}>{t("Save channels", "Сохранить каналы", "Арналарды сақтау")}</Button>
      </form>
      <h3>Browser Push</h3>
      {!data.push_public_key ? <p>{t("Browser Push unavailable. Ask the operator to configure VAPID and HTTPS.", "Браузерные уведомления недоступны. Попросите оператора настроить VAPID и HTTPS.", "Браузер хабарландырулары қолжетімсіз. Оператордан VAPID және HTTPS баптауын сұраңыз.")}</p> :
        !pushSupported ? <p>{t("This browser does not support push on this page.", "Этот браузер не поддерживает push на этой странице.", "Бұл браузер осы бетте push хабарландыруларын қолдамайды.")}</p> :
        <Button disabled={busy} onClick={() => void action(() => enablePush(data.push_public_key!))}>
          {t("Enable on this browser", "Включить в этом браузере", "Осы браузерде қосу")}
        </Button>}
      {data.subscriptions.map(subscription => <div className="list-row" key={subscription.id}>
        <span>{t("Browser registered", "Браузер зарегистрирован", "Браузер тіркелген")} · {date(subscription.created)}</span>
        <Button disabled={busy} onClick={() => void action(() => removePush(subscription.id))}>{t("Remove", "Удалить", "Жою")}</Button>
      </div>)}
      <h3>{t("Delivery history", "История доставки", "Жеткізу тарихы")}</h3>
      {!data.deliveries.length && <p>{t("No delivery attempts yet.", "Попыток доставки пока не было.", "Жеткізу әрекеттері әлі болған жоқ.")}</p>}
      {data.deliveries.map((entry, index) => <div className="list-row" key={index}>
        <span>{entry.channel} · {entry.mode === "demo" ? "Demo Mode" : entry.mode === "testnet" ? "Zcash Testnet" : t("Automation", "Автоматизация")} · {kinds[entry.kind]}</span>
        <small>{date(entry.created)} · {states[entry.status]}</small>
      </div>)}
    </>}
  </section>;
}
