import { activeLocale, interfaceLocale, localized } from "./locale";

export type Mode = "demo" | "testnet";
export type DateRange = { start: string; end: string };
export type Translate = (english: string, russian: string, kazakh?: string) => string;
export type Invoice = {
  id?: string; title: string; mode: Mode; amount: string; recipient: string; description?: string;
  received: string; pending: string; remaining: string; status: string; expires: number; created: number;
  public_id: string; address: string | null; uri: string | null; can_pay: boolean; confirmations: number;
  current_confirmations: number;
  fiat_quote: { currency: string; amount: string; rate: string; source: string; quote_expires: number } | null;
  order_items: {id: string; name: string; quantity: number; amount: string}[] | null;
  store_id?: string;
  store_logo?: string;
  pos?: boolean;
};

export type Transaction = {
  id: string; title: string; category: string; amount: string; created: number; status: string; txid: string | null;
};

export type Workspace = {
  summary: { balance: string; received: string; spent: string; confirming: number; open: number;
    conversions: Record<string, string>; chart: { date: string; income: string; expense: string }[];
    comparison: { received: number | null; spent: number | null };
    average_payment: string | null; conversion: number | null; statuses: Record<string, number>; forecast: string;
    product_sales: {id: string; name: string; units: number}[];
    breakdown: Record<string, { name: string; count: number; received: string }[]> };
  transactions: Transaction[]; invoices: Invoice[];
};

export type WorkspaceRole = "owner" | "admin" | "cashier" | "accountant";
export type Account = { workspace?: {id: string; role: WorkspaceRole; name: string | null}; role: "demo" | "member"; email: string | null; testnet_configured?: boolean; testnet_allowed?: boolean; assistant_external?: boolean };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

let workspaceId: string | undefined;

export function pinWorkspace(id: string | undefined) { workspaceId = id; }

export async function api<T>(path: string, body?: unknown, headers: Record<string, string> = {}, method?: string): Promise<T> {
  const response = await fetch("/api/" + path, {
    signal: AbortSignal.timeout(45000),
    method: method ?? (body === undefined ? "GET" : "POST"),
    cache: "no-store", headers: {  "X-ShieldPay-Language": activeLocale(), ...(workspaceId ? {"X-ShieldPay-Workspace": workspaceId} : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new ApiError(0, localized("Connection unavailable. Try again.", "Соединение недоступно. Повторите попытку.", "Байланыс қолжетімсіз. Қайта көріңіз.")); });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  if (result === null || typeof result !== "object") {
    throw new ApiError(response.ok ? 0 : response.status, localized(
      "Incomplete response. Check your connection and retry.", "Неполный ответ. Проверьте соединение и повторите.", "Жауап толық емес. Байланысты тексеріп, қайталаңыз."));
  }
  if (!response.ok) {
    const message = Array.isArray(result.detail)
      ? result.detail.map((issue: { field: string; message: string }) => `${issue.field}: ${issue.message}`).join(" ")
      : result.detail;
    throw new ApiError(response.status, message || localized("ShieldPay could not complete this request. Try again.", "ShieldPay не смог выполнить запрос. Повторите попытку.", "ShieldPay сұрауды орындай алмады. Қайта көріңіз."));
  }
  return result as T;
}

export async function downloadReport(path: string) {
  const format = /^export\.(csv|xlsx|pdf)\?/.exec(path)?.[1];
  const mime = { csv: "text/csv", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pdf: "application/pdf" };
  if (!workspaceId || !format) throw new Error("Reload the workspace before exporting.");
  const response = await fetch("/api/" + path, {
    cache: "no-store", signal: AbortSignal.timeout(45000),
    headers: { "X-ShieldPay-Workspace": workspaceId, "X-ShieldPay-Language": activeLocale() },
  });
  if (response.status === 409) throw new Error("Workspace changed. Reload before exporting.");
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== mime[format as keyof typeof mime]) {
    throw new Error("Report unavailable. Reload the workspace and retry.");
  }
  const file = await response.blob();
  if (!file.size) throw new Error("Empty report. Try again.");
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = "shieldpay." + format;
  document.body.append(link);
  try { link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); }
}

export async function copy(value: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try { await navigator.clipboard.writeText(value); return; }
    catch { /* Some browsers block the async API but allow a user-initiated copy. */ }
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  const previous = document.activeElement;
  document.body.append(input);
  let copied = false;
  try {
    input.select();
    copied = document.execCommand("copy");
  } catch { copied = false; }
  finally {
    input.remove();
    if (previous instanceof HTMLElement) previous.focus({preventScroll:true});
  }
  if (!copied) throw new Error(localized("Copy failed. Select the link and copy it manually.", "Скопируйте ссылку вручную.", "Сілтемені таңдап, қолмен көшіріңіз."));
}

export function date(timestamp: number) {
  return new Intl.DateTimeFormat(interfaceLocale(), { month: "short", day: "numeric", year: "numeric" }).format(timestamp * 1000);
}

export function displayAmount(amount: string, decimals = 0) {
  const [whole, fraction = ""] = amount.split(".");
  const locale = interfaceLocale();
  const localized = BigInt(whole).toLocaleString(locale);
  const formatted = whole === "-0" ? "-0" : localized;
  const tail = fraction.padEnd(decimals, "0");
  const separator = new Intl.NumberFormat(locale).formatToParts(1.1).find(part => part.type === "decimal")?.value ?? ".";
  return tail ? formatted + separator + tail : formatted;
}
