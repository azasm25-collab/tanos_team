"use client";

import { interfaceLocale } from "@/lib/locale";

import { useCallback, useEffect, useState } from "react";
import { api, type Translate } from "@/lib/api";
import { Qr } from "./shared";
import { Button } from "./ui/button";

type SecurityState = {totp: boolean; sessions: {id: string; current: boolean; expires: number}[]; logins: number[]};
type Setup = {setup: string; secret: string; uri: string};

export function Security({ t, member, notify }: {t: Translate; member: boolean; notify: (text: string, error?: boolean) => void}) {
  const [status, setStatus] = useState<SecurityState>();
  const [setup, setSetup] = useState<Setup>();
  const [recovery, setRecovery] = useState<string[]>();
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => setStatus(await api<SecurityState>("security")), []);
  useEffect(() => { void refresh().catch(error => notify(error.message, true)); }, [notify, refresh]);
  return <section className="surface form-card">
    <h2>{t("Account security", "Безопасность аккаунта")}</h2>
    {!status ? <div className="skeleton" style={{height:70}}/> : <>
      {member && <><div className="list-row"><strong>{t("Two-factor authentication", "Двухфакторная аутентификация")}</strong>
        <span>{status.totp ? t("Enabled", "Включена") : t("Disabled", "Отключена")}</span></div>
        <form method="post" onSubmit={async e => {
          e.preventDefault(); setBusy(true);
          const form = e.currentTarget;
          const fields = new FormData(form);
          try {
            if (status.totp) {
              await api("auth/totp/disable", {password:fields.get("password"), code:fields.get("code")});
              setRecovery(undefined); await refresh();
            } else {
              setSetup(await api<Setup>("auth/totp/setup", {password:fields.get("password")}));
            }
            form.reset();
          } catch (error) { notify((error as Error).message, true); }
          finally { setBusy(false); }
        }}>
          <label>{t("Current password", "Текущий пароль")}<input type="password" name="password" autoComplete="current-password" required minLength={10}/></label>
          {status.totp && <label>{t("Authenticator or recovery code", "Код приложения или резервный код")}<input name="code" autoComplete="one-time-code" required maxLength={64}/></label>}
          <Button type="submit" disabled={busy}>{status.totp ? t("Disable 2FA", "Отключить 2FA") : t("Set up 2FA", "Настроить 2FA")}</Button>
        </form>
        {setup && <form method="post" onSubmit={async e => {
          e.preventDefault(); setBusy(true);
          try {
            const result = await api<{recovery_codes: string[]}>("auth/totp/confirm", {setup:setup.setup, code:new FormData(e.currentTarget).get("code")});
            setSetup(undefined); setRecovery(result.recovery_codes); await refresh();
          } catch (error) { notify((error as Error).message, true); }
          finally { setBusy(false); }
        }}>
          <Qr value={setup.uri} label={t("Authenticator setup QR", "QR-код настройки приложения")}/>
          <p>{t("Enter this key manually if you cannot scan the QR code.", "Если QR-код не сканируется, введите этот ключ вручную.")}</p>
          <code>{setup.secret}</code>
          <label>{t("Authenticator code", "Код приложения")}<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required/></label>
          <Button type="submit" disabled={busy}>{t("Enable 2FA", "Включить 2FA")}</Button>
        </form>}
        {recovery && <div className="callout"><div><strong>{t("Save these single-use recovery codes", "Сохраните одноразовые резервные коды")}</strong>
          <ul>{recovery.map(code => <li key={code}><code>{code}</code></li>)}</ul>
          <Button onClick={() => setRecovery(undefined)}>{t("I saved the codes", "Коды сохранены")}</Button></div></div>}
      </>}
      <h2>{t("Active sessions", "Активные сеансы")}</h2>
      {status.sessions.map(item => <div className="list-row" key={item.id}><span>{item.current ? t("This browser", "Этот браузер") : t("Other browser", "Другой браузер")}</span>
        <time dateTime={new Date(item.expires * 1000).toISOString()}>{t("Expires", "Истекает")} · {new Date(item.expires * 1000).toLocaleString(interfaceLocale())}</time></div>)}
      {status.sessions.some(item => !item.current) && <Button disabled={busy} onClick={async () => {
        setBusy(true);
        try { await api("security/sessions/revoke-others", {}); await refresh(); }
        catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
      }}>{t("End other sessions", "Завершить другие сеансы")}</Button>}
      {member && <div><h2>{t("Successful sign-ins", "Успешные входы")}</h2>
        <ul>{status.logins.map((time, index) => <li key={index}>{new Date(time * 1000).toLocaleString(interfaceLocale())}</li>)}</ul></div>}
    </>}
  </section>;
}
