import { notFound } from "next/navigation";
import { ShieldPay } from "@/components/shieldpay";

const views = new Set(["overview", "wallet", "send", "receive", "transactions", "invoices", "merchant", "analytics",
  "privacy", "assistant", "automation", "developer", "settings", "pos"]);

export default async function Page({ params }: { params: Promise<{ route?: string[] }> }) {
  const route = (await params).route ?? [];
  if (route.length === 0) return <ShieldPay view="landing" />;
  if (route[0] === "qr-doctor") {
    if (route.length === 1) return <ShieldPay view="invoices" qrDoctor />;
    if (route.length === 2 && route[1] === "login") return <ShieldPay view="login" qrDoctor />;
  }
  if (route[0] === "app" && (route.length === 1 || (route.length === 2 && views.has(route[1])))) {
    return <ShieldPay view={route[1] ?? "overview"} />;
  }
  if (route.length === 1 && ["login", "register", "reset-password"].includes(route[0])) return <ShieldPay view={route[0]} />;
  if (route.length === 2 && route[0] === "store" && /^[a-f0-9]{32}$/.test(route[1])) return <ShieldPay view="store" token={route[1]}/>;
  if (route.length === 2 && ["checkout", "report"].includes(route[0]) && /^[a-zA-Z0-9_-]{43,64}$/.test(route[1])) {
    return <ShieldPay view={route[0]} token={route[1]} />;
  }
  notFound();
}
