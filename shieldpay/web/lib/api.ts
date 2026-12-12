export type Mode = "demo" | "testnet";
export type Translate = (english: string, russian: string) => string;
export type Invoice = {
  id?: string; title: string; mode: Mode; amount: string; recipient: string; description?: string;
  received: string; pending: string; remaining: string; status: string; expires: number; created: number;
  public_id: string; address: string | null; uri: string | null; can_pay: boolean; confirmations: number;
  store_id?: string;
};

export type Transaction = {
  id: string; title: string; category: string; amount: string; created: number; status: string; txid: string | null;
};

export type Workspace = {
  summary: { balance: string; received: string; spent: string; confirming: number; open: number;
    conversions: Record<string, string>; chart: { date: string; income: string; expense: string }[] };
  transactions: Transaction[]; invoices: Invoice[];
};

export type Account = { role: "demo" | "member"; email: string | null; testnet_configured?: boolean; testnet_allowed?: boolean };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function api<T>(path: string, body?: unknown, headers: Record<string, string> = {}, method?: string): Promise<T> {
  const response = await fetch("/api/" + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    cache: "no-store", headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = Array.isArray(result.detail)
      ? result.detail.map((issue: { field: string; message: string }) => `${issue.field}: ${issue.message}`).join(" ")
      : result.detail;
    throw new ApiError(response.status, message || "ShieldPay could not complete this request. Try again.");
  }
  return result as T;
}

export async function copy(value: string) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.append(input);
  input.select();
  const copied = document.execCommand("copy");
  input.remove();
  if (!copied) throw new Error("Copy failed. Select the link and copy it manually.");
}

export function date(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(timestamp * 1000);
}

export function displayAmount(amount: string, decimals = 0) {
  const [whole, fraction = ""] = amount.split(".");
  const localized = BigInt(whole).toLocaleString("en-US");
  const formatted = whole === "-0" ? "-0" : localized;
  const tail = fraction.padEnd(decimals, "0");
  return tail ? formatted + "." + tail : formatted;
}
