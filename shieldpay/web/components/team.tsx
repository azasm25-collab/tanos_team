"use client";

import { useEffect, useState } from "react";
import { api, type Translate, type WorkspaceRole } from "@/lib/api";
import { Button } from "./ui/button";

type Space = { id: string; name: string; role: WorkspaceRole };
type DelegatedRole = Exclude<WorkspaceRole, "owner">;
type Member = { id: string; email: string; role: WorkspaceRole };
type Invitation = { email: string; role: DelegatedRole; expires: number };
type Roster = { members: Member[]; invites: Invitation[] };

export function Team({ t, notify }: {t: Translate; notify: (message: string, error?: boolean) => void}) {
  const [spaces, setSpaces] = useState<{active: Space; items: Space[]}>();
  const [roster, setRoster] = useState<Roster>();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const manager = spaces?.active.role === "owner" || spaces?.active.role === "admin";
  const labels: Record<WorkspaceRole, string> = {
    owner: t("Owner", "Владелец", "Иесі"), admin: t("Admin", "Администратор", "Әкімші"),
    cashier: t("Cashier", "Кассир", "Кассир"), accountant: t("Accountant", "Бухгалтер", "Бухгалтер"),
  };

  async function load() {
    const next = await api<{active: Space; items: Space[]}>("team/workspaces");
    setSpaces(next);
    if (next.active.role === "owner" || next.active.role === "admin") setRoster(await api<Roster>("team/members"));
  }
  useEffect(() => { void load().catch(failure => setError(failure.message)); }, []);

  async function action(work: () => Promise<unknown>, refresh = true) {
    setError(""); setBusy(true);
    try { await work(); if (refresh) await load(); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  const roleOptions = (["admin", "cashier", "accountant"] as const)
    .filter(role => role !== "admin" || spaces?.active.role === "owner")
    .map(role => <option value={role} key={role}>{labels[role]}</option>);

  return <section className="surface form-card max-form">
    <h2>{t("Team and workspaces", "Команда и рабочие пространства", "Команда және жұмыс кеңістіктері")}</h2>
    {error && <p className="callout error" role="alert">{error}</p>}
    {spaces && <label>{t("Active workspace", "Текущее пространство", "Белсенді жұмыс кеңістігі")}
      <select value={spaces.active.id} disabled={busy} onChange={event => {
        const id = event.target.value;
        void action(async () => { await api("team/workspace", {id}, {}, "PUT"); window.location.assign("/app/settings"); }, false);
      }}>{spaces.items.map(space => <option key={space.id} value={space.id}>{space.name} · {labels[space.role]}</option>)}</select>
    </label>}
    <form method="post" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      void action(async () => {
        await api("team/accept", {token: fields.get("token")}); form.reset();
        notify(t("Invitation accepted. Select the workspace above.", "Приглашение принято. Выберите пространство выше.", "Шақыру қабылданды. Жоғарыдан жұмыс кеңістігін таңдаңыз."));
      });
    }}>
      <label>{t("Invitation code", "Код приглашения", "Шақыру коды")}<input name="token" required minLength={43} maxLength={43}/></label>
      <Button type="submit" disabled={busy}>{t("Accept invitation", "Принять приглашение", "Шақыруды қабылдау")}</Button>
    </form>
    {manager && roster && <>
      <form method="post" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        setToken("");
        void action(async () => setToken((await api<{token: string}>("team/invites", {email: fields.get("email"), role: fields.get("role")})).token));
      }}>
        <label>{t("Invitee email", "Почта участника", "Шақырылатын адамның поштасы")}<input name="email" type="email" required maxLength={254}/></label>
        <label>{t("Role", "Роль", "Рөл")}<select name="role" defaultValue="cashier">{roleOptions}</select></label>
        <Button type="submit" disabled={busy}>{t("Create invitation", "Создать приглашение", "Шақыру жасау")}</Button>
      </form>
      {token && <label>{t("Send this single-use code to the invitee. It expires in 24 hours.", "Отправьте участнику этот одноразовый код. Он действует 24 часа.", "Бір реттік кодты шақырылған адамға жіберіңіз. Код 24 сағат жарамды.")}<input readOnly value={token} onFocus={event => event.target.select()}/></label>}
      {roster.members.map(person => {
        const editable = person.role !== "owner" && (person.role !== "admin" || spaces?.active.role === "owner");
        return <div className="list-row" key={person.id}><strong>{person.email}</strong>
          {editable ? <><select aria-label={labels[person.role]} value={person.role} disabled={busy} onChange={event => {
            const role = event.target.value;
            void action(() => api(`team/members/${person.id}`, {role}, {}, "PATCH"));
          }}>{roleOptions}</select><Button disabled={busy} onClick={() => void action(() => api(`team/members/${person.id}`, undefined, {}, "DELETE"))}>{t("Remove member", "Удалить участника", "Қатысушыны жою")}</Button></> : <span>{labels[person.role]}</span>}
        </div>;
      })}
      {roster.invites.map(invite => <div className="list-row" key={invite.email}><span>{invite.email} · {labels[invite.role]}</span>
        {(invite.role !== "admin" || spaces?.active.role === "owner") && <Button disabled={busy} onClick={() => {
          setToken("");
          void action(() => api(`team/invites/${encodeURIComponent(invite.email)}`, undefined, {}, "DELETE"));
        }}>{t("Revoke invitation", "Отозвать приглашение", "Шақыруды кері қайтару")}</Button>}</div>)}
    </>}
  </section>;
}
