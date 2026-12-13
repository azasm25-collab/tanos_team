import type { Metadata } from "next";
import { Connectivity } from "@/components/connectivity";
import "./style.css";

export const metadata: Metadata = {
  title: "ShieldPay | Private payments",
  description: "Your money. Your privacy. Your control.",
  appleWebApp: { capable: true, title: "ShieldPay", statusBarStyle: "black-translucent" },
  icons: { icon: "/shieldpay-192.png", apple: "/shieldpay-192.png" },
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="dark"><body><Connectivity/>{children}</body></html>;
}
