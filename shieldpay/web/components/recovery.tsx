"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type Translate } from "@/lib/api";
import { Button } from "./ui/button";

export function Recovery({ t }: {t: Translate}) {
  const [token, setToken] = useState("");
  const [enabled, setEnabled] = useState<boolean>();
  const [sent, setSent] = useState(false);
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const fragment = window.location.hash.slice(1);
    if (fragment) {
      if (/^[a-zA-Z0-9_-]{43}$/.test(fragment)) setToken(fragment);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    let alive = true;
    api<{enabled: boolean}>("auth/recovery").then(result => { if (alive) setEnabled(result.enabled); },
      failure => { if (alive) setError(failure.message); });
    return () => { alive = false; };
  }, []);
  return <main className="auth-main"><section className="surface form-card">
    <h1>{t("Reset your password", "Восстановить пароль")}</h1>
    {sent ? <p role="status">{t("If an account matches the address, a recovery link will arrive by email.", "Если есть аккаунт с этим адресом, ссылка для восстановления придёт по почте.")}</p> :
      complete ? <p role="status">{t("Password changed. Sign in with your new password.", "Пароль изменён. Войдите с новым паролем.")}</p> :
      (token || enabled) ? <form method="post" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError("");
        const values = new FormData(e.currentTarget);
        try {
          if (token) {
            if (values.get("password") !== values.get("confirm")) throw new Error(t("Passwords must match.", "Пароли должны совпадать."));
            await api("auth/recovery/complete", {token,password:values.get("password")});
            setComplete(true); setToken("");
          } else {
            await api("auth/recovery/request", {email:values.get("email")}); setSent(true);
          }
        } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
      }}>
        {token ? <>
          <label>{t("New password", "Новый пароль")}<input type="password" name="password" minLength={10} maxLength={128} autoComplete="new-password" required/></label>
          <label>{t("Confirm new password", "Подтвердите новый пароль")}<input type="password" name="confirm" minLength={10} maxLength={128} autoComplete="new-password" required/></label>
        </> : <label>{t("Email", "Электронная почта")}<input name="email" type="email" maxLength={254} autoComplete="email" required/></label>}
        <Button variant="solid" type="submit" disabled={busy}>{token ? t("Change password", "Изменить пароль") : t("Request recovery link", "Запросить ссылку")}</Button>
      </form> : enabled === false ? <p>{t("Password recovery is unavailable on this deployment.", "На этом сервере восстановление пароля недоступно.")}</p> :
        !error && <div className="skeleton" style={{height:72}}/>}
    {error && <p className="error" role="alert">{error}</p>}
    <Link className="text-link" href="/login">{t("Sign in", "Войти")}</Link>
  </section></main>;
}
