import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ShieldCheck } from "lucide-react";
import { localized } from "@/lib/locale";
import { downloadReport, type Translate } from "@/lib/api";
import { Button } from "./ui/button";

export function ReportButton({path, children}: {path: string; children: React.ReactNode}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <>
    <Button disabled={busy} aria-busy={busy} onClick={async () => {
      setBusy(true); setError("");
      try { await downloadReport(path); }
      catch (failure) { setError((failure as Error).message); }
      finally { setBusy(false); }
    }}>{children}</Button>
    {error && <span className="error" role="alert">{error}</span>}
  </>;
}

export function Brand({ small = false }: { small?: boolean }) {
  return <span className="brand"><span className="logo"><ShieldCheck size={small ? 18 : 22} strokeWidth={2.5}/></span>ShieldPay</span>;
}

const russianStatuses: Record<string, string> = {
  Pending: "Ожидает", Confirming: "Подтверждается", Confirmed: "Подтверждено", Paid: "Оплачен",
  Expired: "Истёк", Underpaid: "Недоплата", Overpaid: "Переплата", Cancelled: "Отменён",
};

export function Status({ value, t }: { value: string; t: Translate }) {
  return <span className={`status ${value.toLowerCase()}`}><i />{t(value, russianStatuses[value] ?? value)}</span>;
}

export function Qr({ value, label, download }: { value: string; label: string; download?: string }) {
  const [image, setImage] = useState<{ value: string; png: string }>();
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(value, { width: 264, margin: 3, errorCorrectionLevel: "M" })
      .then(png => { if (current) setImage({ value, png }); })
      .catch(() => { if (current) setFailed(value); });
    return () => { current = false; };
  }, [value]);
  if (failed === value) return <p role="alert">{localized("QR unavailable. Use the payment link.", "QR-код недоступен. Используйте ссылку на оплату.", "QR коды қолжетімсіз. Төлем сілтемесін пайдаланыңыз.")}</p>;
  // The data URL is generated locally and never sent to an image optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return image?.value === value ? <>
    <img className="qr" width={172} height={172} src={image.png} alt={label} />
    {download && <a className="text-link" href={image.png} download="shieldpay-qr.png">{download}</a>}
  </> : <div className="skeleton qr" aria-label={label} />;
}

export function Empty({ title, description }: { title: string; description?: string }) {
  return <div className="empty"><span className="icon-box"><ShieldCheck size={20}/></span><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

export function usePagination<T>(rows: T[], size = 20) {
  const [index, setIndex] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(index, pages - 1);
  return {rows:rows.slice(page * size, (page + 1) * size), page, pages, setIndex};
}

export function PageControls({ page, pages, setIndex, t }: {
  page: number; pages: number; setIndex: (value: number) => void; t: Translate;
}) {
  if (pages <= 1) return null;
  return <div className="action-row pagination">
    <Button disabled={page === 0} onClick={() => setIndex(page - 1)}>{t("Previous", "Назад")}</Button>
    <span aria-live="polite">{page + 1} / {pages}</span>
    <Button disabled={page >= pages - 1} onClick={() => setIndex(page + 1)}>{t("Next", "Далее")}</Button>
  </div>;
}
