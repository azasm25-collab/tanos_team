import type { ReactNode } from "react";
import { displayAmount } from "@/lib/api";
import { QrCode } from "lucide-react";
import { Qr } from "./shared";

type TicketProps = {
  title: string;
  amount?: string;
  destination?: string;
  code?: { value: string; label: string; download?: string };
  caption?: string;
  mark?: ReactNode;
  children: ReactNode;
};

export function PaymentTicket({ title, amount, destination, code, caption, mark, children }: TicketProps) {
  return <section className="payment-ticket" aria-label={title}>
    <header><h2>{title}</h2>{mark}</header>
    <div className="ticket-body">
      {code ? <Qr {...code}/> : <div className="ticket-blank" aria-hidden="true"><QrCode size={64} strokeWidth={1.2}/></div>}
      {amount && <strong className="ticket-amount">{displayAmount(amount, 2)} ZEC</strong>}
      {destination && <span className="ticket-destination">{destination}</span>}
    </div>
    <div className="ticket-tear" aria-hidden="true"><span/></div>
    <div className="ticket-footer">
      {code && caption && <div className="ticket-request">
        <span>{caption}</span>
        <code>{code.value}</code>
      </div>}
      {children}
    </div>
  </section>;
}
