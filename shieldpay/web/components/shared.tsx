import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ShieldCheck } from "lucide-react";
import type { Translate } from "@/lib/api";

export function Brand({ small = false }: { small?: boolean }) {
  return <span className="brand"><span className="logo"><ShieldCheck size={small ? 18 : 22} strokeWidth={2.5}/></span>ShieldPay</span>;
}

const localized: Record<string, string> = {
  Pending: "Ожидает", Confirming: "Подтверждается", Confirmed: "Подтверждено", Paid: "Оплачен",
  Expired: "Истёк", Underpaid: "Недоплата", Overpaid: "Переплата",
};

export function Status({ value, t }: { value: string; t: Translate }) {
  return <span className={`status ${value.toLowerCase()}`}><i />{t(value, localized[value] ?? value)}</span>;
}

export function Qr({ value, label }: { value: string; label: string }) {
  const [image, setImage] = useState<{ value: string; png: string }>();
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(value, { width: 264, margin: 3, errorCorrectionLevel: "M" })
      .then(png => { if (current) setImage({ value, png }); })
      .catch(() => { if (current) setFailed(value); });
    return () => { current = false; };
  }, [value]);
  if (failed === value) return <p role="alert">QR unavailable. Use the payment link.</p>;
  // The data URL is generated locally and never sent to an image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return image?.value === value ? <img className="qr" width={172} height={172} src={image.png} alt={label} /> : <div className="skeleton qr" aria-label={label} />;
}

export function Empty({ title, description }: { title: string; description?: string }) {
  return <div className="empty"><span className="icon-box"><ShieldCheck size={20}/></span><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}
