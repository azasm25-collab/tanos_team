import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "ShieldPay | Private payments",
  description: "Your money. Your privacy. Your control.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-theme="dark"><body>{children}</body></html>;
}
