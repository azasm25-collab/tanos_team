"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  ArrowDownLeft, ArrowRight, ArrowUpRight, Bell, ChartNoAxesCombined, Check, ChevronDown, CircleHelp,
  Code2, FileText, LayoutDashboard, LockKeyhole, LogOut, Menu, Moon, Plus,
  Search, Settings, ShieldCheck, Sparkles, Store, Sun, Wallet, X, Zap, ArrowLeftRight
} from "lucide-react";
import { api, ApiError, displayAmount, type Account, type Mode, type Translate, type Workspace } from "@/lib/api";
import { Activity, Overview } from "./overview";
import { Checkout, InvoiceForm, InvoiceTable } from "./invoice";
import { Assistant, Automation, Developer, Merchant, Privacy, Report, Send, type Prefill } from "./features";
import { Brand, Empty, Status } from "./shared";
import { Button, buttonClass } from "./ui/button";

const navigation = [
  { id:"overview", en:"Overview", ru:"Обзор", icon:LayoutDashboard },
  { id:"wallet", en:"Wallet", ru:"Кошелёк", icon:Wallet },
  { id:"transactions", en:"Transactions", ru:"Операции", icon:ArrowLeftRight },
  { id:"invoices", en:"Invoices", ru:"Счета", icon:FileText },
  { id:"merchant", en:"Merchant portal", ru:"Магазины", icon:Store },
  { id:"analytics", en:"Analytics", ru:"Аналитика", icon:ChartNoAxesCombined },
  { id:"privacy", en:"Privacy center", ru:"Приватность", icon:ShieldCheck },
  { id:"assistant", en:"Financial assistant", ru:"Помощник", icon:Sparkles },
  { id:"automation", en:"Automation", ru:"Автоматизация", icon:Zap },
  { id:"developer", en:"Developer hub", ru:"Разработчикам", icon:Code2 },
  { id:"settings", en:"Settings", ru:"Настройки", icon:Settings },
  { id:"send", en:"Send payment", ru:"Отправить платёж", icon:ArrowUpRight },
  { id:"receive", en:"Receive payment", ru:"Получить платёж", icon:ArrowDownLeft },
];

const detail: Record<string, [string, string]> = {
  overview:["Track your payments, invoices, and cash flow in one place.", "Следите за платежами, счетами и движением средств в одном месте."],
  wallet:["Review tracked funds and open payment requests in your wallet.", "Следите за поступлениями и открывайте запросы в кошельке."],
  invoices:["Create, share and reconcile Zcash payment requests.", "Создавайте счета Zcash, делитесь ими и проверяйте оплату."],
  transactions:["Review confirmed and pending payment activity.", "Просматривайте подтверждённые и ожидающие платежи."],
  privacy:["Choose what you disclose and manage who can access it.", "Выбирайте, чем делиться, и управляйте доступом."],
  merchant:["Organize stores, product catalogs and checkout links.", "Управляйте магазинами, каталогами и ссылками оплаты."],
  analytics:["Explore income, expenses and settlement activity.", "Анализируйте доходы, расходы и поступления."],
  automation:["Prepare invoices with reusable templates and reminders.", "Используйте шаблоны и напоминания для выставления счетов."],
  assistant:["Explore your financial activity with the local assistant.", "Анализируйте платежи с локальным помощником."],
  developer:["Integrate Demo checkout into your website or service.", "Интегрируйте демо-оплату в сайт или сервис."],
  settings:["Manage appearance, language and your ShieldPay session.", "Настройте внешний вид, язык и сеанс ShieldPay."],
  send:["Prepare a payment for approval in an external Zcash wallet.", "Подготовьте перевод для подтверждения во внешнем кошельке."],
  receive:["Create a shareable request for an incoming payment.", "Создайте ссылку для входящего платежа."],
};

export function ShieldPay({ view, token }: { view: string; token?: string }) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [locale, setLocale] = useState<"en" | "ru">("en");
  const [theme, setTheme] = useState("dark");
  const [mode, setMode] = useState<Mode>("demo");
  const [account, setAccount] = useState<Account | null>();
  const [workspace, setWorkspace] = useState<Workspace>();
  const [days, setDays] = useState(30);
  const [command, setCommand] = useState(false);
  const [query, setQuery] = useState("");
  const [mobile, setMobile] = useState(false);
  const [showNotices, setShowNotices] = useState(false);
  const [notices, setNotices] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [direction, setDirection] = useState("all");
  const [prefill, setPrefill] = useState<Prefill>();
  const [toast, setToast] = useState<{ text: string; error: boolean; id: number }>();
  const [loadingError, setLoadingError] = useState("");
  const [busy, setBusy] = useState(false);
  const previous = useRef<Workspace | undefined>(undefined);
  const requestNumber = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const t = useCallback<Translate>((en, ru) => locale === "ru" ? ru : en, [locale]);
  const notify = useCallback((text: string, error = false) => setToast({ text, error, id: Date.now() }), []);
  const publicView = ["checkout", "report"].includes(view);
  const authentication = ["landing", "register", "login"].includes(view);

  useEffect(() => {
    setLocale(localStorage.getItem("shieldpay-language") === "ru" ? "ru" : "en");
    setTheme(localStorage.getItem("shieldpay-theme") === "light" ? "light" : "dark");
    setMode(localStorage.getItem("shieldpay-mode") === "testnet" ? "testnet" : "demo");
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), 4300);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (publicView) return;
    let active = true;
    api<Account>("auth/me").then(user => {
      if (!active) return;
      if (!user.testnet_allowed) { setMode("demo"); localStorage.setItem("shieldpay-mode", "demo"); }
      setAccount(user);
    }, failure => {
      if (!active) return;
      setAccount(null);
      if (failure instanceof ApiError && failure.status === 401 && !authentication) router.replace("/login");
      else if (!(failure instanceof ApiError && failure.status === 401)) setLoadingError(failure.message);
    });
    return () => { active = false; };
  }, [router, authentication, publicView]);

  const refresh = useCallback(async () => {
    const request = ++requestNumber.current;
    try {
      const next = await api<Workspace>(`workspace?mode=${mode}&days=${days}`);
      if (request !== requestNumber.current) return;
      const earlier = previous.current;
      if (earlier) {
        const old = new Set(earlier.transactions.filter(row => row.status === "Confirmed").map(row => row.id));
        const newRows = next.transactions.filter(row => !old.has(row.id) && row.status === "Confirmed" && !row.amount.startsWith("-"));
        if (newRows.length) {
          const text = t(`Payment received: ${newRows[0].amount} ZEC · ${newRows[0].title}`, `Получено: ${newRows[0].amount} ZEC · ${newRows[0].title}`);
          setNotices(items => [text, ...items].slice(0, 12)); notify(text);
        }
      }
      previous.current = next; setWorkspace(next); setLoadingError("");
    } catch (failure) {
      if (request !== requestNumber.current) return;
      if (failure instanceof ApiError && failure.status === 401) router.replace("/login");
      else setLoadingError((failure as Error).message);
    }
  }, [days, mode, notify, router, t]);

  useEffect(() => {
    if (!account || authentication || publicView) return;
    void refresh();
    const timer = setInterval(refresh, 8500);
    return () => { clearInterval(timer); requestNumber.current++; };
  }, [account, refresh, authentication, publicView]);

  useEffect(() => {
    if (view !== "invoices") return;
    const draft = sessionStorage.getItem("shieldpay-invoice-prefill");
    if (draft) {
      setPrefill(JSON.parse(draft));
      sessionStorage.removeItem("shieldpay-invoice-prefill");
    }
  }, [view]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !authentication && !publicView) {
        event.preventDefault(); setCommand(open => !open);
      }
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [authentication, publicView]);

  useEffect(() => {
    if (command && !dialog.current?.open) dialog.current?.showModal();
    if (!command && dialog.current?.open) dialog.current.close();
  }, [command]);

  const changeLocale = () => {
    const value = locale === "en" ? "ru" : "en";
    setLocale(value); localStorage.setItem("shieldpay-language", value);
  };
  const changeTheme = () => {
    const value = theme === "dark" ? "light" : "dark";
    setTheme(value); localStorage.setItem("shieldpay-theme", value);
  };
  const switchMode = (value: Mode) => {
    if (mode === value) return;
    if (value === "testnet" && account?.role !== "member") {
      notify(t("Create an account to use Testnet.", "Создайте аккаунт для использования Testnet."), true);
      router.push("/register"); return;
    }
    if (value === "testnet" && !account?.testnet_allowed) { notify(t("Testnet is available to the configured operator.", "Testnet доступен настроенному оператору."), true); return; }
    previous.current = undefined; setWorkspace(undefined); setNotices([]);
    setMode(value); localStorage.setItem("shieldpay-mode", value);
  };
  const fillInvoice = (draft: Prefill) => {
    sessionStorage.setItem("shieldpay-invoice-prefill", JSON.stringify(draft));
    router.push("/app/invoices");
  };
  const demo = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!account || account.role !== "demo") await api("auth/demo", {});
      localStorage.setItem("shieldpay-mode", "demo");
      router.push("/app/overview");
    } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
  };
  const logout = async () => {
    try { await api("auth/logout", {}); setAccount(null); router.push("/login"); }
    catch (error) { notify((error as Error).message, true); }
  };

  const toastNode = <AnimatePresence>{toast && <motion.div className={`toast ${toast.error ? "toast-error" : ""}`} role={toast.error ? "alert" : "status"}
    key={toast.id} initial={reducedMotion ? false : { opacity:0, y:10 }} animate={{opacity:1,y:0}} exit={{opacity:0,y:6}}>
    {toast.error ? <CircleHelp size={18}/> : <Check size={18}/>}<span>{toast.text}</span><button aria-label={t("Dismiss", "Закрыть")} className="small-button" onClick={() => setToast(undefined)}><X size={16}/></button>
  </motion.div>}</AnimatePresence>;

  const publicTools = <div className="public-tools action-row">
    <Button variant="ghost" onClick={changeLocale} aria-label={t("Change language", "Сменить язык")}>{locale === "en" ? "RU" : "EN"}</Button>
    <Button variant="ghost" onClick={changeTheme} aria-label={t("Switch theme", "Сменить тему")}>{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</Button>
  </div>;
  if (view === "checkout" && token) return <>{publicTools}<Checkout key={token} token={token} t={t} notify={notify}/>{toastNode}</>;
  if (view === "report" && token) return <>{publicTools}<Report key={token} token={token} t={t}/>{toastNode}</>;
  if (authentication) return <div className="landing">
    <header className="site-header"><Link href="/"><Brand/></Link><div className="action-row"><Button variant="ghost" onClick={changeLocale} aria-label="Change language">{locale === "en" ? "RU" : "EN"}</Button>
      <Button variant="ghost" onClick={changeTheme} aria-label="Switch theme">{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</Button>
      {view === "landing" && <Link className={buttonClass()} href={account ? "/app/overview" : "/login"}>{account ? t("Workspace", "Кабинет") : t("Sign in", "Войти")}</Link>}</div></header>
    {view === "landing" ? <main className="landing-main">
      <motion.section initial={reducedMotion ? false : { opacity:0,y:10 }} animate={{opacity:1,y:0}}>
        <div className="mode-pill"><ShieldCheck size={15}/>{t("Payments powered by Zcash", "Платежи на базе Zcash")}</div>
        <h1>{t("Your money. Your privacy.", "Ваши деньги. Ваша приватность.")}<br/><span>{t("Your control.", "Ваш контроль.")}</span></h1>
        <p>{t("Send and accept Zcash, share payment links and reconcile invoices from one workspace.", "Отправляйте и принимайте Zcash, делитесь ссылками на оплату и сверяйте счета в одном кабинете.")}</p>
        <div className="action-row landing-actions"><Button variant="solid" onClick={demo} disabled={busy}>{t("Launch demo", "Запустить демо")} <ArrowRight size={17}/></Button>
          <Link className={buttonClass()} href="/register">{t("Create account", "Создать аккаунт")}</Link></div>
      </motion.section>
      <div className="landing-features">
        {[[FileText,t("Payment links", "Ссылки оплаты"),t("A checkout and QR code for every invoice.", "Страница оплаты и QR-код для каждого счёта.")],
          [ShieldCheck,t("Selective disclosure", "Выборочное раскрытие"),t("Share only the figures you choose.", "Публикуйте только выбранные показатели.")],
          [Wallet,t("External wallets", "Внешние кошельки"),t("Approve Testnet payments in your wallet.", "Подтверждайте Testnet-платежи в своём кошельке.")]].map(([Icon,title,subtitle]) => {
          const Item = Icon as typeof Wallet;
          return <div className="surface" key={String(title)}><span className="icon-box gold"><Item size={20}/></span><h2>{String(title)}</h2><p>{String(subtitle)}</p></div>;
        })}
      </div>
    </main> : <main className="auth-main"><section className="surface form-card">
      <h1>{view === "register" ? t("Create an account", "Создать аккаунт") : t("Sign in to ShieldPay", "Войти в ShieldPay")}</h1>
      <form onSubmit={async e => {
        e.preventDefault(); const fields = new FormData(e.currentTarget); setBusy(true);
        try { await api(`auth/${view}`, {email: fields.get("email"), password: fields.get("password")}); router.push("/app/overview"); }
        catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
      }}><label>Email<input name="email" type="email" maxLength={254} required autoComplete="email" placeholder="you@example.com"/></label>
        <label>{t("Password", "Пароль")}<input name="password" type="password" minLength={10} maxLength={128} required
          autoComplete={view === "register" ? "new-password" : "current-password"}/><small>{t("At least 10 characters", "Не менее 10 символов")}</small></label>
        <Button type="submit" variant="solid" disabled={busy}>{view === "register" ? t("Create account", "Зарегистрироваться") : t("Sign in", "Войти")}</Button></form>
      <div className="action-row"><Button onClick={demo} disabled={busy}>{t("Launch demo", "Запустить демо")}</Button>
        <Link className="text-link" href={view === "register" ? "/login" : "/register"}>{view === "register" ? t("Sign in", "Войти") : t("Create account", "Создать аккаунт")}</Link></div>
    </section></main>}
    <footer className="site-footer"><span>ShieldPay</span><span>{t("Built for the Zcash hackathon", "Проект для хакатона Zcash")}</span></footer>{toastNode}
  </div>;

  const current = navigation.find(item => item.id === view) ?? navigation[0];
  const feature = { t, mode, notify };
  const search = query.toLowerCase().trim();
  const matchingInvoices = search ? workspace?.invoices.filter(item => item.title.toLowerCase().includes(search)).slice(0, 6) : [];
  const menu = (ids: string[]) => navigation.filter(item => ids.includes(item.id)).map(item => <Link key={item.id}
    href={`/app/${item.id}`} className={view === item.id ? "nav-link active" : "nav-link"} aria-current={view === item.id ? "page" : undefined} onClick={() => setMobile(false)}><item.icon size={17}/>{t(item.en,item.ru)}</Link>);

  return <div className="app-layout">
    {mobile && <button className="scrim" onClick={() => setMobile(false)} aria-label={t("Close menu", "Закрыть меню")}/>}
    <aside className={`sidebar ${mobile ? "sidebar-open" : ""}`}>
      <Link href="/app/overview" className="sidebar-brand"><Brand/></Link>
      <div className="workspace-label"><span className="workspace-avatar">S</span><div><strong>{t("ShieldPay Workspace", "Кабинет ShieldPay")}</strong><small>{account?.role === "member" ? t("Personal account", "Личный аккаунт") : t("Demo workspace", "Демо-пространство")}</small></div></div>
      <nav aria-label={t("Workspace navigation", "Навигация")}>
        <p>{t("WORKSPACE", "КАБИНЕТ")}</p>{menu(["overview","wallet","transactions","invoices","merchant","analytics"])}
        <p>{t("TOOLS", "ИНСТРУМЕНТЫ")}</p>{menu(["privacy","assistant","automation","developer"])}
      </nav>
      <div className="sidebar-bottom">
        <div className="private-note"><span className="icon-box gold"><LockKeyhole size={15}/></span><div><strong>{t("Non-custodial", "Некастодиально")}</strong><small>{t("Your keys stay in your wallet", "Ключи остаются в кошельке")}</small></div></div>
        {menu(["settings"])}
      </div>
    </aside>

    <div className="main-area">
      <header className="topbar"><div className="action-row top-location"><button className="small-button mobile-toggle" onClick={() => setMobile(true)} aria-label={t("Open menu", "Открыть меню")}><Menu size={22}/></button>
        <span className="breadcrumb">{t("Workspace", "Кабинет")} <span>/</span> <strong>{t(current.en,current.ru)}</strong></span></div>
        <div className="top-actions">
          <Button className="search-button" onClick={() => { setQuery(""); setCommand(true); }}><Search size={16}/><span>{t("Search…", "Поиск…")}</span><kbd>Ctrl K</kbd></Button>
          <label className="mode-pill mode-control"><i/><select aria-label={t("Payment mode", "Режим оплаты")} value={mode} onChange={e => switchMode(e.target.value as Mode)}><option value="demo">Demo Mode</option><option value="testnet">Testnet Mode</option></select><ChevronDown size={13}/></label>
          <Button variant="ghost" className="icon-button" onClick={changeTheme} aria-label={t("Switch theme", "Сменить тему")}>{theme === "dark" ? <Sun size={18}/> : <Moon size={18}/>}</Button>
          <div className="notice-wrap"><Button variant="ghost" className="icon-button" onClick={() => setShowNotices(!showNotices)} aria-expanded={showNotices} aria-label={t("Notifications", "Уведомления")}><Bell size={18}/>{notices.length > 0 && <i/>}</Button>
            {showNotices && <div className="surface notice-menu"><strong>{t("Notifications", "Уведомления")}</strong>
              {notices.length ? notices.map((notice,index) => <p key={index}>{notice}</p>) : <p>{t("No new notifications", "Новых уведомлений нет")}</p>}</div>}</div>
          <Link href="/app/settings" className="user-avatar" aria-label={t("Account settings", "Настройки аккаунта")}>{account?.email?.slice(0,2).toUpperCase() ?? "SP"}</Link>
        </div>
      </header>
      <main>
        <div className="page-heading"><div><h1>{t(current.en,current.ru)}</h1><p>{t(...detail[view])}</p></div>
          {view !== "invoices" && <Link href="/app/invoices" className={buttonClass("solid")}><Plus size={18}/>{t("New invoice", "Новый счёт")}</Link>}</div>
        {loadingError && <p className="callout error" role="alert">{loadingError}<Button onClick={refresh}>{t("Retry", "Повторить")}</Button></p>}
        {mode === "testnet" && account && !account.testnet_configured && <p className="callout"><CircleHelp size={18}/>{t("Testnet wallet RPC is not configured on this deployment.", "В этом развёртывании RPC кошелька Testnet не настроен.")}</p>}
        {!workspace ? <div className="loading-grid" aria-busy="true"><div className="skeleton"/><div className="skeleton"/><div className="skeleton"/><div className="skeleton"/></div> :
          <motion.div className="page-content" key={view + mode} initial={reducedMotion ? false : {opacity:0,y:5}} animate={{opacity:1,y:0}} transition={{duration:.18}}>
          {["overview","analytics"].includes(view) && <Overview data={workspace} mode={mode} days={days} setDays={setDays} t={t} analyticsOnly={view === "analytics"}/>}
          {["invoices","receive"].includes(view) && <>
            <InvoiceForm key={JSON.stringify(prefill)} t={t} mode={mode} refresh={refresh} notify={notify} initial={prefill}/>
            {view === "invoices" && <><label className="filter-label">{t("Search invoices", "Поиск счетов")}<input value={filter} onChange={e => setFilter(e.target.value)} placeholder={t("Title or recipient", "Название или получатель")}/></label>
              <InvoiceTable t={t} notify={notify} refresh={refresh} invoices={workspace.invoices} filter={filter}/></>}
          </>}
          {view === "transactions" && <section className="surface transactions-card"><div className="panel-heading"><div><h2>{t("Transaction history", "История операций")}</h2><p>{t("Incoming and outgoing workspace activity.", "Входящие и исходящие операции.")}</p></div>
            <div className="action-row"><input value={filter} onChange={e => setFilter(e.target.value)} aria-label={t("Filter transactions", "Поиск операций")} placeholder={t("Search transactions", "Поиск операций")}/>
              <select value={direction} onChange={e => setDirection(e.target.value)} aria-label={t("Transaction direction", "Направление операции")}><option value="all">{t("All types", "Все типы")}</option><option value="in">{t("Incoming", "Входящие")}</option><option value="out">{t("Outgoing", "Исходящие")}</option></select>
              <a className={buttonClass()} href={`/api/export.csv?mode=${mode}`}>CSV</a></div></div>
            <Activity t={t} rows={workspace.transactions.filter(row => row.title.toLowerCase().includes(filter.toLowerCase()) &&
              (direction === "all" || row.amount.startsWith("-") === (direction === "out")))}/></section>}
          {view === "wallet" && <><section className="surface form-card max-form"><span className="icon-box gold"><Wallet size={22}/></span>
            <h2>{mode === "demo" ? t("Demo balance", "Демо-баланс") : t("Confirmed invoice receipts", "Подтверждённые поступления по счетам")}</h2>
            <strong className="big-number">{displayAmount(workspace.summary.balance,2)} ZEC</strong>
            <p>{mode === "demo" ? t("A simulated balance for this workspace.", "Симулированный баланс кабинета.") : t("The spendable balance and outgoing transfers are shown in your external wallet.", "Доступный баланс и исходящие переводы отображаются во внешнем кошельке.")}</p>
            <div className="action-row"><Link className={buttonClass("solid")} href="/app/receive"><ArrowDownLeft size={17}/>{t("Receive ZEC", "Получить ZEC")}</Link><Link className={buttonClass()} href="/app/send"><ArrowUpRight size={17}/>{t("Send ZEC", "Отправить ZEC")}</Link></div></section>
            <InvoiceTable invoices={workspace.invoices.filter(invoice => invoice.status === "Confirming")} refresh={refresh} notify={notify} t={t}/></>}
          {view === "send" && <Send {...feature} updated={refresh}/>}
          {view === "privacy" && <Privacy {...feature}/>}
          {view === "assistant" && <Assistant {...feature}/>}
          {view === "merchant" && <><Merchant {...feature} prefill={fillInvoice}/>
            <InvoiceTable invoices={workspace.invoices.filter(invoice => invoice.store_id)} refresh={refresh} notify={notify} t={t}/></>}
          {view === "automation" && <Automation {...feature} prefill={fillInvoice} updated={refresh}/>}
          {view === "developer" && <Developer {...feature} checkout={workspace.invoices[0]?.public_id}/>}
          {view === "settings" && <section className="surface form-card max-form"><h2>{t("Preferences", "Предпочтения")}</h2>
            <div className="list-row"><strong>{t("Language", "Язык")}</strong><Button onClick={changeLocale}>{locale === "en" ? "English → Русский" : "Русский → English"}</Button></div>
            <div className="list-row"><strong>{t("Appearance", "Тема")}</strong><Button onClick={changeTheme}>{theme === "dark" ? t("Switch to light", "Светлая тема") : t("Switch to dark", "Тёмная тема")}</Button></div>
            <div className="list-row"><strong>{account?.email ?? t("Demo session", "Демо-сеанс")}</strong><Button onClick={logout}><LogOut size={16}/>{t("Sign out", "Выйти")}</Button></div>
            {account?.role === "demo" && <Link href="/register" className={buttonClass("solid")}>{t("Create a Testnet account", "Создать аккаунт Testnet")}</Link>}
          </section>}
        </motion.div>}
      </main>
      <footer className="app-footer"><span><ShieldCheck size={14}/> ShieldPay</span><span>{mode === "demo" ? t("Demo Mode · simulated data", "Demo Mode · симуляция") : "Zcash Testnet"}</span></footer>
    </div>
    <dialog ref={dialog} className="command" onClose={() => setCommand(false)} onClick={e => { if (e.target === e.currentTarget) { const bounds = e.currentTarget.getBoundingClientRect(); if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) setCommand(false); } }}>
      <div className="command-search"><Search size={20}/><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={t("Search pages and invoices…", "Поиск страниц и счетов…")} aria-label={t("Global search", "Глобальный поиск")}/><Button variant="ghost" onClick={() => setCommand(false)}>Esc</Button></div>
      <div className="command-results">{navigation.filter(item => `${item.en} ${item.ru}`.toLowerCase().includes(search)).map(item => <Link key={item.id} href={`/app/${item.id}`} onClick={() => setCommand(false)}><item.icon size={17}/> {t(item.en,item.ru)}</Link>)}
        {matchingInvoices?.map(invoice => <Link key={invoice.public_id} href={`/checkout/${invoice.public_id}`} onClick={() => setCommand(false)}><FileText size={17}/> {invoice.title}<Status value={invoice.status} t={t}/></Link>)}
        {search && !matchingInvoices?.length && !navigation.some(item => `${item.en} ${item.ru}`.toLowerCase().includes(search)) && <Empty title={t("No results", "Ничего не найдено")}/>}
      </div>
    </dialog>
    {toastNode}
  </div>;
}
