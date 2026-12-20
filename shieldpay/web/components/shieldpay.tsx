"use client";

import Link from "next/link";
import { TestnetWallet } from "./testnet-wallet";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  ArrowDownLeft, ArrowUpRight, ChartNoAxesCombined, Check, ChevronDown, CircleHelp,
  Code2, FileText, LayoutDashboard, LockKeyhole, LogOut, Menu, Moon, Plus,
  Search, Settings, ShieldCheck, Sparkles, Store, Sun, Wallet, X, Zap, ArrowLeftRight, PanelLeft, Eye, EyeOff, ScanLine
} from "lucide-react";
import { api, pinWorkspace, ApiError, displayAmount, type Account, type DateRange, type Mode, type Translate, type Workspace } from "@/lib/api";
import { kazakh, preferredLocale, type Locale } from "@/lib/locale";
import { Activity, Overview } from "./overview";
import { Checkout, InvoiceForm, InvoiceTable } from "./invoice";
import { Assistant, Automation, Developer, Merchant, Privacy, Report, Send, type Prefill } from "./features";
import { Brand, Empty, ReportButton, Status } from "./shared";
import { Button, buttonClass } from "./ui/button";
import { Storefront } from "./storefront";
import { Pos } from "./pos";
import { Security } from "./security";
import { Team } from "./team";
import { NotificationSettings } from "./notification-settings";
import { Notifications } from "./notifications";
import { RatesPanel } from "./rates";
import { Landing } from "./landing";
import { DemoGuide } from "./demo-guide";
import { Recovery } from "./recovery";

const navigation = [
  { id:"overview", en:"Overview", ru:"Обзор", icon:LayoutDashboard },
  { id:"wallet", en:"Wallet", ru:"Кошелёк", icon:Wallet },
  { id:"transactions", en:"Transactions", ru:"Операции", icon:ArrowLeftRight },
  { id:"invoices", en:"Invoices", ru:"Счета", icon:FileText },
  { id:"merchant", en:"Merchant portal", ru:"Магазины", icon:Store },
  { id:"pos", en:"Point of sale", ru:"Касса", icon:ScanLine },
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
  pos:["Accept in-person payments and review your shift.", "Принимайте платежи на кассе и просматривайте отчёт за смену."],
  analytics:["Explore income, expenses and settlement activity.", "Анализируйте доходы, расходы и поступления."],
  automation:["Prepare invoices with reusable templates and reminders.", "Используйте шаблоны и напоминания для выставления счетов."],
  assistant:["Explore your financial activity with the local assistant.", "Анализируйте платежи с локальным помощником."],
  developer:["Integrate Demo checkout into your website or service.", "Интегрируйте демо-оплату в сайт или сервис."],
  settings:["Manage appearance, language and your ShieldPay session.", "Настройте внешний вид, язык и сеанс ShieldPay."],
  send:["Prepare a payment for approval in an external Zcash wallet.", "Подготовьте перевод для подтверждения во внешнем кошельке."],
  receive:["Create a shareable request for an incoming payment.", "Создайте ссылку для входящего платежа."],
};

export function ShieldPay({ view, token, qrDoctor = false }: { view: string; token?: string; qrDoctor?: boolean }) {
  const router = useRouter();
  const loginRoute = qrDoctor ? "/qr-doctor/login" : "/login";
  const signedInRoute = qrDoctor ? "/qr-doctor" : "/app/overview";
  const reducedMotion = useReducedMotion();
  const [locale, setLocale] = useState<Locale>("en");
  const [theme, setTheme] = useState("light");
  const [mode, setMode] = useState<Mode>("demo");
  const [authAttempt, setAuthAttempt] = useState(0);
  const [account, setAccount] = useState<Account | null>();
  const [workspace, setWorkspace] = useState<Workspace>();
  const [days, setDays] = useState(30);
  const [range, setRange] = useState<DateRange>();
  const [balanceHidden, setBalanceHidden] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [command, setCommand] = useState(false);
  const [query, setQuery] = useState("");
  const [mobile, setMobile] = useState(false);
  const [filter, setFilter] = useState("");
  const [direction, setDirection] = useState("all");
  const [prefill, setPrefill] = useState<Prefill>();
  const [draftVersion, setDraftVersion] = useState(0);
  const [toast, setToast] = useState<{ text: string; error: boolean; id: number }>();
  const [loadingError, setLoadingError] = useState("");
  const [busy, setBusy] = useState(false);
  const previous = useRef<Workspace | undefined>(undefined);
  const requestNumber = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const t = useCallback<Translate>((en, ru, kk) => locale === "ru" ? ru : locale === "kk" ? kk ?? kazakh[en] ?? en : en, [locale]);
  const notify = useCallback((text: string, error = false) => setToast({ text, error, id: Date.now() }), []);
  const publicView = ["checkout", "report", "store"].includes(view);
  const authentication = ["landing", "register", "login", "reset-password"].includes(view);

  useEffect(() => {
    const initialLocale = preferredLocale();
    document.documentElement.lang = initialLocale;
    document.cookie = `shieldpay_language=${initialLocale}; Path=/; SameSite=Lax; Max-Age=31536000`;
    setLocale(initialLocale);
    setTheme(localStorage.getItem("shieldpay-theme") === "dark" ? "dark" : "light");
    setMode(localStorage.getItem("shieldpay-mode") === "testnet" ? "testnet" : "demo");
    setBalanceHidden(localStorage.getItem("shieldpay-hide-balance") === "true");
    setCollapsed(localStorage.getItem("shieldpay-sidebar") === "collapsed");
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
    setLoadingError("");
    api<Account>("auth/me").then(user => {
      if (!active) return;
      if (!user?.workspace?.id || !["owner", "admin", "accountant", "cashier"].includes(user.workspace.role)) {
        throw new Error("Could not verify workspace access. Retry sign-in.");
      }
      if (user.workspace.role === "cashier" && view === "overview") router.replace("/app/pos");
      if (!user.testnet_allowed) { setMode("demo"); localStorage.setItem("shieldpay-mode", "demo"); }
      pinWorkspace(user.workspace?.id);
      setAccount(user);
    }).catch(failure => {
      if (!active) return;
      pinWorkspace(undefined);
      setAccount(null);
      if (failure instanceof ApiError && failure.status === 401 && !authentication) router.replace(loginRoute);
      else if (!(failure instanceof ApiError && failure.status === 401)) setLoadingError(failure.message);
    });
    return () => { active = false; };
  }, [router, authentication, publicView, loginRoute, authAttempt, view]);

  const refresh = useCallback(async () => {
    const request = ++requestNumber.current;
    try {
      const period = new URLSearchParams({ mode, days: String(days), ...range });
      const next = await api<Workspace>(`workspace?${period}`);
      if (request !== requestNumber.current) return;
      const earlier = previous.current;
      if (earlier) {
        const old = new Set(earlier.transactions.filter(row => row.status === "Confirmed").map(row => row.id));
        const newRows = next.transactions.filter(row => !old.has(row.id) && row.status === "Confirmed" && !row.amount.startsWith("-"));
        if (newRows.length) {
          const text = t("Payment received", "Платёж получен", "Төлем түсті") + `: ${displayAmount(newRows[0].amount)} ZEC · ${newRows[0].title}`;
          notify(text);
        }
      }
      previous.current = next; setWorkspace(next); setLoadingError("");
    } catch (failure) {
      if (request !== requestNumber.current) return;
      if (failure instanceof ApiError && failure.status === 401) {
        pinWorkspace(undefined); setAccount(null); setWorkspace(undefined); router.replace(loginRoute);
      } else if (failure instanceof ApiError && failure.status === 422 && range) {
        setRange(undefined); notify(failure.message, true);
      }
      else { setLoadingError((failure as Error).message); setWorkspace(undefined); }
    }
  }, [days, mode, notify, range, router, t, loginRoute]);

  useEffect(() => {
    if (!account || authentication || publicView) return;
    void refresh();
    const timer = setInterval(refresh, 8500);
    const offline = () => { requestNumber.current++; setWorkspace(undefined); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(timer); requestNumber.current++;
      window.removeEventListener("offline", offline); window.removeEventListener("online", refresh);
    };
  }, [account, refresh, authentication, publicView]);

  useEffect(() => {
    if (view !== "invoices") return;
    const draft = sessionStorage.getItem("shieldpay-invoice-prefill");
    if (draft) {
      setPrefill(JSON.parse(draft));
      setDraftVersion(value => value + 1);
      sessionStorage.removeItem("shieldpay-invoice-prefill");
    }
  }, [view]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobile(false);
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

  const changeLocale = (value: Locale) => {
    document.documentElement.lang = value; document.cookie = `shieldpay_language=${value}; Path=/; SameSite=Lax; Max-Age=31536000`; setLocale(value); localStorage.setItem("shieldpay-language", value);
  };
  const languageSelect = <select aria-label={t("Language", "Язык")} value={locale} onChange={e => changeLocale(e.target.value as Locale)}>
    <option value="en">English</option><option value="ru">Русский</option><option value="kk">Қазақша</option>
  </select>;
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
    previous.current = undefined; setWorkspace(undefined);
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
      router.push(signedInRoute);
    } catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
  };
  const logout = async () => {
    try { await api("auth/logout", {}); pinWorkspace(undefined); setAccount(null); setWorkspace(undefined); router.push("/login"); }
    catch (error) { notify((error as Error).message, true); }
  };

  const toastNode = <AnimatePresence>{toast && <motion.div className={`toast ${toast.error ? "toast-error" : ""}`} role={toast.error ? "alert" : "status"}
    key={toast.id} initial={reducedMotion ? false : { opacity:0, y:10 }} animate={{opacity:1,y:0}} exit={{opacity:0,y:6}}>
    {toast.error ? <CircleHelp size={18}/> : <Check size={18}/>}<span>{toast.text}</span><button aria-label={t("Dismiss", "Закрыть")} className="small-button" onClick={() => setToast(undefined)}><X size={16}/></button>
  </motion.div>}</AnimatePresence>;

  const publicTools = <div className="public-tools action-row">
    {languageSelect}
    <Button variant="ghost" onClick={changeTheme} aria-label={t("Switch theme", "Сменить тему")}>{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</Button>
  </div>;
  if (view === "checkout" && token) return <>
    <header className="site-header"><Link href="/" aria-label={t("ShieldPay home", "Главная ShieldPay", "ShieldPay басты беті")}><Brand/></Link>{publicTools}</header>
    <Checkout key={token} token={token} t={t} notify={notify}/>{toastNode}
  </>;
  if (view === "report" && token) return <>{publicTools}<Report key={token} token={token} t={t}/>{toastNode}</>;
  if (view === "store" && token) return <>{publicTools}<Storefront key={token} id={token} t={t}/>{toastNode}</>;
  if (authentication) return <div className="landing">
    <header className="site-header"><Link href="/"><Brand/></Link><div className="action-row">{languageSelect}
      <Button variant="ghost" onClick={changeTheme} aria-label={t("Switch theme", "Сменить тему")}>{theme === "dark" ? <Sun size={17}/> : <Moon size={17}/>}</Button>
      {view === "landing" && <Link className={buttonClass()} href={account ? "/app/overview" : "/login"}>{account ? t("Workspace", "Кабинет") : t("Sign in", "Войти")}</Link>}</div></header>
    {view === "landing" ? <Landing t={t} demo={demo} busy={busy}/> : view === "reset-password" ? <Recovery t={t}/> : <main className="auth-main"><section className="surface form-card">
      <h1>{view === "register" ? t("Create an account", "Создать аккаунт") : t("Sign in to ShieldPay", "Войти в ShieldPay")}</h1>
      <form method="post" onSubmit={async e => {
        e.preventDefault(); const fields = new FormData(e.currentTarget); setBusy(true);
        try { await api(`auth/${view}`, {email: fields.get("email"), password: fields.get("password"), code: view === "login" ? fields.get("code") || undefined : undefined}); router.push(signedInRoute); }
        catch (error) { notify((error as Error).message, true); } finally { setBusy(false); }
      }}><label>{t("Email", "Электронная почта")}<input name="email" type="email" maxLength={254} required autoComplete="email" placeholder="you@example.com"/></label>
        <label>{t("Password", "Пароль")}<input name="password" type="password" minLength={10} maxLength={128} required
          autoComplete={view === "register" ? "new-password" : "current-password"}/><small>{t("At least 10 characters", "Не менее 10 символов")}</small></label>
        {view === "login" && <label>{t("Authenticator or recovery code (if enabled)", "Код приложения или резервный код (если 2FA включена)")}<input name="code" autoComplete="one-time-code" maxLength={64}/></label>}
        <Button type="submit" variant="solid" disabled={busy}>{view === "register" ? t("Create account", "Зарегистрироваться") : t("Sign in", "Войти")}</Button></form>
      <div className="action-row"><Button onClick={demo} disabled={busy}>{t("Launch demo", "Запустить демо")}</Button>
        <Link className="text-link" href={view === "register" ? "/login" : "/register"}>{view === "register" ? t("Sign in", "Войти") : t("Create account", "Создать аккаунт")}</Link></div>
      {view === "login" && <Link className="text-link" href="/reset-password">{t("Forgot your password?", "Забыли пароль?")}</Link>}
    </section></main>}
    <footer className="site-footer"><span>ShieldPay</span>{view === "landing" && <nav className="action-row" aria-label={t("Footer", "Подвал", "Төменгі мәзір")}>
      <a className="text-link" href="#dashboard-preview">{t("Dashboard preview", "Предпросмотр кабинета", "Басқару тақтасын алдын ала көру")}</a>
      <a className="text-link" href="#faq">{t("FAQ", "Частые вопросы", "Жиі қойылатын сұрақтар")}</a>
      <a className="text-link" href="/api/docs">{t("API documentation", "Документация API", "API құжаттамасы")}</a>
    </nav>}</footer>{toastNode}
  </div>;

  if (!account?.workspace) return <main className="auth-main">
    {loadingError ? <section className="surface form-card">
      <p role="alert" className="error">{loadingError}</p>
      <Button onClick={() => setAuthAttempt(value => value + 1)}>{t("Retry", "Повторить")}</Button>
      <Link href={loginRoute}>{t("Sign in", "Войти")}</Link>
    </section> : <div className="skeleton" aria-busy="true">{t("Loading workspace…", "Загрузка кабинета…")}</div>}
  </main>;
  const role = account.workspace.role;
  const canCreate = role === "owner" || role === "admin";
  const canOpen = (page: string) => {
    if (role === "owner" || page === "settings") return true;
    if (role === "cashier") return page === "pos";
    if (role === "accountant") return ["overview", "analytics", "transactions", "assistant", "invoices"].includes(page);
    return role === "admin" && !["wallet", "send", "privacy", "developer"].includes(page);
  };
  const current = navigation.find(item => item.id === view) ?? navigation[0];
  const feature = { t, mode, notify };
  const localWallet = mode === "testnet" && role === "owner" && account?.role === "member"
    && ["wallet", "receive", "send"].includes(view);
  const search = query.toLowerCase().trim();
  const matchingInvoices = search ? workspace?.invoices.filter(item => item.title.toLowerCase().includes(search)).slice(0, 6) : [];
  const menu = (ids: string[]) => navigation.filter(item => ids.includes(item.id) && canOpen(item.id)).map(item => <Link key={item.id}
    href={`/app/${item.id}`} className={view === item.id ? "nav-link active" : "nav-link"} aria-current={view === item.id ? "page" : undefined} title={t(item.en,item.ru)} aria-label={t(item.en,item.ru)} onClick={() => setMobile(false)}><item.icon size={17}/><span>{t(item.en,item.ru)}</span></Link>);

  return <div className={`app-layout ${collapsed ? "sidebar-collapsed" : ""}`}>
    {mobile && <button className="scrim" onClick={() => setMobile(false)} aria-label={t("Close menu", "Закрыть меню")}/>}
    <aside className={`sidebar ${mobile ? "sidebar-open" : ""}`}>
      <Link href={role === "cashier" ? "/app/pos" : "/app/overview"} className="sidebar-brand"><Brand/></Link>
      <div className="workspace-label"><span className="workspace-avatar">S</span><div><strong>{t("ShieldPay Workspace", "Кабинет ShieldPay")}</strong><small>{role !== "owner" ? account?.workspace?.name : account?.role === "member" ? t("Personal account", "Личный аккаунт") : t("Demo workspace", "Демо-пространство")}</small></div></div>
      <nav aria-label={t("Workspace navigation", "Навигация")}>
        <p>{t("WORKSPACE", "КАБИНЕТ")}</p>{menu(["overview","wallet","transactions","invoices","merchant","analytics","pos"])}
        <p>{t("TOOLS", "ИНСТРУМЕНТЫ")}</p>{menu(["privacy","assistant","automation","developer"])}
      </nav>
      <div className="sidebar-bottom">
        <div className="private-note"><span className="icon-box gold"><LockKeyhole size={15}/></span><div><strong>{t("Non-custodial", "Некастодиально")}</strong><small>{t("Your keys stay in your wallet", "Ключи остаются в кошельке")}</small></div></div>
        {menu(["settings"])}
      </div>
    </aside>

    <div className="main-area">
      <header className="topbar"><div className="action-row top-location"><button className="small-button mobile-toggle" onClick={() => setMobile(true)} aria-label={t("Open menu", "Открыть меню")}><Menu size={22}/></button>
        <Button variant="ghost" className="desktop-toggle" aria-label={t("Toggle sidebar", "Свернуть или раскрыть меню")} aria-expanded={!collapsed} onClick={() => {
          localStorage.setItem("shieldpay-sidebar", collapsed ? "expanded" : "collapsed"); setCollapsed(!collapsed);
        }}><PanelLeft size={18}/></Button>
        <span className="breadcrumb">{t("Workspace", "Кабинет")} <span>/</span> <strong>{t(current.en,current.ru)}</strong></span></div>
        <div className="top-actions">
          <Button variant="ghost" className="icon-button" aria-label={t("Hide balance", "Скрыть баланс")} aria-pressed={balanceHidden} onClick={() => {
            localStorage.setItem("shieldpay-hide-balance", String(!balanceHidden)); setBalanceHidden(!balanceHidden);
          }}>{balanceHidden ? <EyeOff size={18}/> : <Eye size={18}/>}</Button>
          <Button className="search-button" aria-label={t("Search workspace", "Поиск по кабинету")} onClick={() => { setQuery(""); setCommand(true); }}><Search size={16}/><span>{t("Search…", "Поиск…")}</span><kbd>Ctrl K</kbd></Button>
          <label className="mode-pill mode-control"><i/><select aria-label={t("Payment mode", "Режим оплаты")} value={mode} onChange={e => switchMode(e.target.value as Mode)}><option value="demo">Demo Mode</option><option value="testnet">Testnet Mode</option></select><ChevronDown size={13}/></label>
          <Button variant="ghost" className="icon-button" onClick={changeTheme} aria-label={t("Switch theme", "Сменить тему")}>{theme === "dark" ? <Sun size={18}/> : <Moon size={18}/>}</Button>
          {account && <Notifications key={mode} mode={mode} t={t}/>}
          <Link href="/app/settings" className="user-avatar" aria-label={t("Account settings", "Настройки аккаунта")}>{account?.email?.slice(0,2).toUpperCase() ?? "SP"}</Link>
        </div>
      </header>
      <main>
        <div className="page-heading"><div><h1>{t(current.en,current.ru)}</h1><p>{t(...detail[view])}</p></div>
          {view !== "invoices" && canCreate && <Link href="/app/invoices" className={buttonClass("solid")}><Plus size={18}/>{t("New invoice", "Новый счёт")}</Link>}</div>
        {loadingError && <p className="callout error" role="alert">{loadingError}<Button onClick={refresh}>{t("Retry", "Повторить")}</Button></p>}
        {mode === "testnet" && account && !account.testnet_configured && canOpen("wallet") && !localWallet && <p className="callout"><CircleHelp size={18}/>{t("Shielded invoice tracking needs Zallet.", "Для отслеживания защищённых счетов нужен Zallet.")} <Link className="text-link" href="/app/wallet">{t("Open transparent Testnet wallet", "Открыть прозрачный кошелёк Testnet")}</Link></p>}
        {!canOpen(view) ? <p className="callout">{t("Your workspace role does not allow this page.", "Ваша роль не даёт доступа к этой странице.", "Жұмыс кеңістігіндегі рөліңіз бұл бетке кіруге рұқсат бермейді.")} <Link className="text-link" href={role === "cashier" ? "/app/pos" : "/app/settings"}>{role === "cashier" ? t("Point of sale", "Касса") : t("Settings", "Настройки")}</Link></p> :
        !workspace && view !== "settings" ? <div className="loading-grid" aria-busy="true"><div className="skeleton"/><div className="skeleton"/><div className="skeleton"/><div className="skeleton"/></div> :
          <motion.div className="page-content" key={view + mode} initial={reducedMotion ? false : {opacity:0,y:5}} animate={{opacity:1,y:0}} transition={{duration:.18}}>
          {workspace && <>
          {view === "overview" && account?.role === "demo" && mode === "demo" && <DemoGuide t={t}/>}
          {["overview","analytics"].includes(view) && <Overview canOpenWallet={canOpen("wallet")} data={workspace} mode={mode} days={days} setDays={value => { setRange(undefined); setDays(value); }} range={range} setRange={setRange} balanceHidden={balanceHidden} t={t} analyticsOnly={view === "analytics"}/>}
          {localWallet && <TestnetWallet balanceHidden={balanceHidden} t={t} notify={notify} />}
          {["invoices","receive"].includes(view) && !localWallet && <>
            {canCreate && <InvoiceForm invoices={workspace.invoices} key={draftVersion} t={t} mode={mode} refresh={refresh} notify={notify} initial={prefill}/>}
            {view === "invoices" && <><label className="filter-label">{t("Search invoices", "Поиск счетов")}<input value={filter} onChange={e => setFilter(e.target.value)} placeholder={t("Title or recipient", "Название или получатель")}/></label>
              <InvoiceTable t={t} notify={notify} refresh={refresh} invoices={workspace.invoices} filter={filter} readOnly={!canCreate} qrDoctor={qrDoctor} duplicate={draft => {
                setPrefill(draft); setDraftVersion(value => value + 1); window.scrollTo({top: 0});
              }}/></>}
          </>}
          {view === "transactions" && <section className="surface transactions-card"><div className="panel-heading"><div><h2>{t("Transaction history", "История операций")}</h2><p>{t("Incoming and outgoing workspace activity.", "Входящие и исходящие операции.")}</p></div>
            <div className="action-row"><input value={filter} onChange={e => setFilter(e.target.value)} aria-label={t("Filter transactions", "Поиск операций")} placeholder={t("Search transactions", "Поиск операций")}/>
              <select value={direction} onChange={e => setDirection(e.target.value)} aria-label={t("Transaction direction", "Направление операции")}><option value="all">{t("All types", "Все типы")}</option><option value="in">{t("Incoming", "Входящие")}</option><option value="out">{t("Outgoing", "Исходящие")}</option></select>
              <ReportButton path={`export.csv?mode=${mode}`}>CSV</ReportButton></div></div>
            <Activity t={t} rows={workspace.transactions.filter(row => row.title.toLowerCase().includes(filter.toLowerCase()) &&
              (direction === "all" || row.amount.startsWith("-") === (direction === "out")))}/></section>}
          {view === "wallet" && !localWallet && <><section className="surface form-card max-form"><span className="icon-box gold"><Wallet size={22}/></span>
            <h2>{mode === "demo" ? t("Demo balance", "Демо-баланс") : t("Confirmed invoice receipts", "Подтверждённые поступления по счетам")}</h2>
            <strong className="big-number">{balanceHidden ? "••••" : displayAmount(workspace.summary.balance,2)} ZEC</strong>
            <p>{mode === "demo" ? t("A simulated balance for this workspace.", "Симулированный баланс кабинета.") : t("The spendable balance and outgoing transfers are shown in your external wallet.", "Доступный баланс и исходящие переводы отображаются во внешнем кошельке.")}</p>
            <div className="action-row"><Link className={buttonClass("solid")} href="/app/receive"><ArrowDownLeft size={17}/>{t("Receive ZEC", "Получить ZEC")}</Link><Link className={buttonClass()} href="/app/send"><ArrowUpRight size={17}/>{t("Send ZEC", "Отправить ZEC")}</Link></div></section>
            <RatesPanel mode={mode} t={t}/>
            <InvoiceTable invoices={workspace.invoices.filter(invoice => invoice.status === "Confirming")} refresh={refresh} notify={notify} t={t}/></>}
          {view === "send" && !localWallet && <Send {...feature} updated={refresh}/>}
          {view === "privacy" && <Privacy {...feature}/>}
          {view === "assistant" && <Assistant {...feature} prefill={canCreate ? fillInvoice : undefined} external={!!account?.assistant_external} locale={locale}/>}
          {view === "merchant" && <><Merchant {...feature} prefill={fillInvoice}/>
            <InvoiceTable invoices={workspace.invoices.filter(invoice => invoice.store_id)} refresh={refresh} notify={notify} t={t}/></>}
          {view === "pos" && <Pos {...feature} invoices={workspace.invoices} refresh={refresh}/>}
          {view === "automation" && <Automation {...feature} prefill={fillInvoice} updated={refresh}/>}
          {view === "developer" && <Developer {...feature} member={account?.role === "member"}/>}
          </>}
          {view === "settings" && <><section className="surface form-card max-form"><h2>{t("Preferences", "Предпочтения")}</h2>
            <div className="list-row"><strong>{t("Language", "Язык")}</strong>{languageSelect}</div>
            <div className="list-row"><strong>{t("Appearance", "Тема")}</strong><Button onClick={changeTheme}>{theme === "dark" ? t("Switch to light", "Светлая тема") : t("Switch to dark", "Тёмная тема")}</Button></div>
            <div className="list-row"><strong>{account?.email ?? t("Demo session", "Демо-сеанс")}</strong><Button onClick={logout}><LogOut size={16}/>{t("Sign out", "Выйти")}</Button></div>
            {account?.role === "demo" && <Link href="/register" className={buttonClass("solid")}>{t("Create a Testnet account", "Создать аккаунт Testnet")}</Link>}
          </section>{account?.role === "member" && <><Team t={t} notify={notify}/><NotificationSettings t={t}/></>}<Security t={t} member={account?.role === "member"} notify={notify}/></>}
        </motion.div>}
      </main>
      <footer className="app-footer"><span><ShieldCheck size={14}/> ShieldPay</span><span>{mode === "demo" ? t("Demo Mode · simulated data", "Demo Mode · симуляция") : "Zcash Testnet"}</span></footer>
    </div>
    <nav className="mobile-navigation" aria-label={t("Quick navigation", "Быстрая навигация")}>
      {menu(role === "cashier" ? ["pos","settings"] : ["overview","wallet","invoices","merchant"])}
      <button className="nav-link" aria-expanded={mobile} onClick={() => setMobile(!mobile)}><Menu size={17}/><span>{t("More", "Ещё")}</span></button>
    </nav>
    <dialog ref={dialog} className="command" onClose={() => setCommand(false)} onClick={e => { if (e.target === e.currentTarget) { const bounds = e.currentTarget.getBoundingClientRect(); if (e.clientX < bounds.left || e.clientX > bounds.right || e.clientY < bounds.top || e.clientY > bounds.bottom) setCommand(false); } }}>
      <div className="command-search"><Search size={20}/><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder={t("Search pages and invoices…", "Поиск страниц и счетов…")} aria-label={t("Global search", "Глобальный поиск")}/><Button variant="ghost" onClick={() => setCommand(false)}>Esc</Button></div>
      <div className="command-results">{navigation.filter(item => canOpen(item.id) && `${item.en} ${item.ru}`.toLowerCase().includes(search)).map(item => <Link key={item.id} href={`/app/${item.id}`} onClick={() => setCommand(false)}><item.icon size={17}/> {t(item.en,item.ru)}</Link>)}
        {matchingInvoices?.map(invoice => <Link key={invoice.public_id} href={`/checkout/${invoice.public_id}`} onClick={() => setCommand(false)}><FileText size={17}/> {invoice.title}<Status value={invoice.status} t={t}/></Link>)}
        {search && !matchingInvoices?.length && !navigation.some(item => canOpen(item.id) && `${item.en} ${item.ru}`.toLowerCase().includes(search)) && <Empty title={t("No results", "Ничего не найдено")}/>}
      </div>
    </dialog>
    {toastNode}
  </div>;
}
