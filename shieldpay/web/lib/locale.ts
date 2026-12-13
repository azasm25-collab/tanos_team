import { kazakhWorkspace } from "./kazakh-workspace";
import { kazakhPublic } from "./kazakh-public";

export type Locale = "en" | "ru" | "kk";

export function activeLocale(): Locale {
  if (typeof document === "undefined") return "en";
  const language = document.documentElement.lang;
  return language === "ru" || language === "kk" ? language : "en";
}

export function localized(english: string, russian: string, kazakh: string) {
  return { en: english, ru: russian, kk: kazakh }[activeLocale()];
}

export function preferredLocale(): Locale {
  const saved = localStorage.getItem("shieldpay-language");
  if (saved === "en" || saved === "ru" || saved === "kk") return saved;
  return navigator.languages.map(language => language.split("-")[0]).find(
    (language): language is Locale => language === "en" || language === "ru" || language === "kk",
  ) ?? "en";
}

export const kazakh: Record<string, string> = {
  ...kazakhWorkspace,
  ...kazakhPublic,
  "Overview": "Шолу", "Wallet": "Әмиян", "Transactions": "Операциялар", "Invoices": "Шоттар",
  "Merchant portal": "Дүкендер", "Point of sale": "Касса", "Analytics": "Талдау", "Privacy center": "Құпиялық орталығы",
  "Financial assistant": "Қаржы көмекшісі", "Automation": "Автоматтандыру", "Developer hub": "Әзірлеушілерге",
  "Settings": "Баптаулар", "Send payment": "Төлем жіберу", "Receive payment": "Төлем қабылдау",
  "WORKSPACE": "ЖҰМЫС КЕҢІСТІГІ", "TOOLS": "ҚҰРАЛДАР", "Workspace": "Жұмыс кеңістігі",
  "New invoice": "Жаңа шот", "Create invoice": "Шот жасау", "Invoice title": "Шот атауы",
  "Amount (ZEC)": "Сома (ZEC)", "Amount (KZT)": "Сома (KZT)", "Amount (USD)": "Сома (USD)", "Amount (EUR)": "Сома (EUR)",
  "Invoice currency": "Шот валютасы", "Displayed recipient": "Көрсетілетін алушы", "Private description": "Жабық сипаттама",
  "Expires in": "Жарамдылық мерзімі", "Create payment link": "Төлем сілтемесін жасау", "Lock exchange rate": "Бағамды бекіту",
  "Invoice created": "Шот жасалды", "Open checkout": "Төлемді ашу", "Copy link": "Сілтемені көшіру",
  "Pending": "Күтілуде", "Confirming": "Расталуда", "Confirmed": "Расталды", "Paid": "Төленді",
  "Expired": "Мерзімі өтті", "Underpaid": "Толық төленбеді", "Overpaid": "Артық төленді", "Cancelled": "Бас тартылды",
  "Received": "Алынды", "Remaining": "Қалған сома", "Expires": "Жарамды мерзімі", "Time left": "Қалған уақыт",
  "Cash flow": "Ақша ағыны", "Income": "Кіріс", "Expenses": "Шығыс", "Open invoices": "Ашық шоттар",
  "Demo balance": "Демо теңгерім", "Tracked receipts": "Есепке алынған түсімдер", "Recent activity": "Соңғы операциялар",
  "View all": "Барлығын көру", "Language": "Тіл", "Appearance": "Көрініс", "Preferences": "Параметрлер",
  "Switch to light": "Ашық тақырып", "Switch to dark": "Қараңғы тақырып", "Switch theme": "Тақырыпты ауыстыру",
  "Search…": "Іздеу…", "More": "Тағы", "Retry": "Қайталау", "Apply": "Қолдану", "Refresh": "Жаңарту",
  "Notifications": "Хабарландырулар", "No new notifications": "Жаңа хабарландырулар жоқ", "Hide balance": "Теңгерімді жасыру",
  "Launch demo": "Демоны іске қосу", "Get started": "Бастау", "Explore features": "Мүмкіндіктерді шолу",
  "Sign in": "Кіру", "Sign out": "Шығу", "Password": "Құпиясөз", "Create account": "Тіркелу",
  "Simulate payment": "Төлемді модельдеу", "Confirm demo payment": "Демо төлемді растау",
  "Demo payments are simulated. No funds are transferred.": "Демо төлемдер модельденеді. Қаражат аударылмайды.",
  "Exact amount": "Дәл сома", "Partial payment": "Ішінара төлем", "Overpayment": "Артық төлем",
  "Published store": "Жарияланған дүкен", "Create a store": "Дүкен жасау", "Store name": "Дүкен атауы",
  "Add store": "Дүкен қосу", "Add to catalog": "Каталогқа қосу", "Add to cart": "Себетке қосу", "Shopping cart": "Себет",
  "Category": "Санат", "All categories": "Барлық санаттар", "Search products": "Тауарларды іздеу",
  "Register": "Касса", "Shift summary": "Ауысым есебі", "Next payment": "Келесі төлем", "Full screen": "Толық экран",
  "Download receipt": "Түбіртекті жүктеу", "Checkout unavailable": "Төлем беті қолжетімсіз",
  "Privacy Preview": "Құпиялықты алдын ала көру", "Create disclosure link": "Есеп сілтемесін жасау", "Hidden": "Жасырылған",
  "Shared financial report": "Ортақ қаржы есебі", "Revoke": "Қолжетімділікті тоқтату", "Access log": "Қолжетімділік журналы",
  "Account security": "Аккаунт қауіпсіздігі", "Active sessions": "Белсенді сеанстар",
  "Two-factor authentication": "Екі факторлы аутентификация", "Current password": "Ағымдағы құпиясөз",
};

export function interfaceLocale() {
  if (typeof document === "undefined") return "en-US";
  return { en:"en-US", ru:"ru-RU", kk:"kk-KZ" }[document.documentElement.lang] ?? "en-US";
}
