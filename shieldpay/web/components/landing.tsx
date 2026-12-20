"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Code2, FileText, ScanLine, ShieldCheck, Store, Wallet } from "lucide-react";
import { displayAmount, type Translate } from "@/lib/api";
import { PaymentTicket } from "./payment-ticket";
import { Status } from "./shared";
import { Button, buttonClass } from "./ui/button";

export function Landing({ t, demo, busy }: { t: Translate; demo: () => void; busy: boolean }) {
  const [payment, setPayment] = useState("Pending");
  const [previewUrl, setPreviewUrl] = useState("");
  useEffect(() => { setPreviewUrl(window.location.origin + "/#dashboard-preview"); }, []);
  const features = [
    [FileText, t("Payment links", "Ссылки оплаты"), t("Send a branded checkout and payment QR code with each invoice.", "Отправляйте страницу оплаты и QR-код вместе со счётом.")],
    [ShieldCheck, t("Privacy center", "Приватность"), t("Preview individual metrics, set a view limit and revoke access when a report is no longer needed.", "Выбирайте показатели, ограничивайте просмотры и отзывайте доступ к отчёту.")],
    [Wallet, t("Zcash Testnet", "Тестовая сеть Zcash"), t("Approve payments in an external wallet. ShieldPay reads settlements from a watch-only wallet.", "Подтверждайте платежи во внешнем кошельке. ShieldPay отслеживает поступления через кошелёк для просмотра.")],
    [Store, "ShieldPay Store", t("Publish a catalog and cart with Demo or Testnet checkout.", "Опубликуйте каталог и корзину с демо-оплатой или оплатой в Testnet.", "Каталог пен себетті демо немесе сынақ желісіндегі төлеммен жариялаңыз.")],
    [ScanLine, "ShieldPay POS", t("Take a payment from a touch-friendly register and share a receipt after settlement.", "Принимайте оплату на сенсорной кассе и выдавайте квитанцию после поступления.")],
    [Code2, "Developer API", t("Create a Demo checkout through the API with an idempotency key.", "Создавайте страницы демо-оплаты по API с ключом идемпотентности.")],
  ] as const;
  return <main className="landing-main">
    <div className="landing-hero">
      <section className="landing-intro">
        <h1>{t("Your money. Your privacy.", "Ваши деньги. Ваша приватность.")}<br/><span>{t("Your control.", "Ваш контроль.")}</span></h1>
        <p>{t("Accept Zcash, track invoices and share financial reports with the people you choose.", "Принимайте Zcash, отслеживайте счета и предоставляйте доступ к отчётам выбранным людям.")}</p>
        <div className="action-row landing-actions">
          <Button variant="solid" onClick={demo} disabled={busy}>{t("Launch demo", "Запустить демо")}<ArrowRight size={17}/></Button>
          <Link className={buttonClass()} href="/register">{t("Get started", "Начать")}</Link>
        </div>
        <a className="text-link" href="#features">{t("Explore features", "Изучить возможности")}<ArrowRight size={15}/></a>
      </section>
      <PaymentTicket title={t("Illustrative invoice", "Пример счёта")} amount="2.50"
        mark={<Status value={payment} t={t}/>}
        code={previewUrl ? { value: previewUrl, label: t("Open the dashboard preview", "Открыть пример кабинета", "Кабинет үлгісін ашу") } : undefined}
        destination={t("Scan to view the demo", "Сканируйте для просмотра демо", "Демоны көру үшін сканерлеңіз")}>
        <div className="landing-preview-flow" aria-live="polite">
          {["Pending","Confirming","Paid"].map((stage, index) => <div key={stage} className={index <= ["Pending","Confirming","Paid"].indexOf(payment) ? "preview-step active" : "preview-step"}>
            <Status value={stage} t={t}/>
          </div>)}
        </div>
        <Button variant="solid" onClick={() => setPayment(payment === "Pending" ? "Confirming" : payment === "Confirming" ? "Paid" : "Pending")}>
          {payment === "Pending" ? t("Simulate payment", "Симулировать оплату") : payment === "Confirming" ?
            t("Confirm demo payment", "Подтвердить демо-платёж") : t("Reset preview", "Сбросить пример")}
        </Button>
      </PaymentTicket>
    </div>
    <section id="dashboard-preview" className="landing-section">
      <h2>{t("Dashboard preview", "Предпросмотр кабинета", "Басқару тақтасын алдын ала көру")}</h2>
      <div className="surface form-card">
        <p>{t("The preview follows the example payment above.", "Данные в этом примере обновляются при изменении платежа выше.", "Бұл көрініс жоғарыдағы үлгі төлеммен бірге жаңарады.")}</p>
        <div className="list-row"><strong>{t("Illustrative invoice", "Пример счёта")}</strong>
          <span>{displayAmount("2.50", 2)} ZEC</span><Status value={payment} t={t}/></div>
        <div className="list-row"><strong>{t("Confirmed invoice receipts", "Подтверждённые поступления по счетам")}</strong>
          <output>{displayAmount(payment === "Paid" ? "2.50" : "0", 2)} ZEC</output></div>
      </div>
    </section>
    <section id="features" className="landing-section">
      <h2>{t("Payments for your business", "Платежи для бизнеса")}</h2>
      <div className="landing-features">{features.map(([Icon, title, description]) => <article className="surface" key={title}>
        <span className="icon-box gold"><Icon size={20}/></span><h3>{title}</h3><p>{description}</p>
      </article>)}</div>
    </section>
    <section className="landing-section">
      <h2>{t("How payments work", "Как проходит оплата")}</h2>
      <ol className="landing-steps">
        <li>{t("Create an invoice and send the payment link.", "Создайте счёт и отправьте ссылку на оплату.")}</li>
        <li>{t("The customer reviews and approves the Testnet payment in their wallet.", "Клиент проверяет и подтверждает Testnet-платёж в своём кошельке.")}</li>
        <li>{t("ShieldPay records confirmations. Download the receipt once the invoice is settled.", "ShieldPay фиксирует подтверждения. После оплаты скачайте квитанцию.")}</li>
      </ol>
    </section>
    <section id="faq" className="landing-section">
      <h2>{t("FAQ", "Частые вопросы", "Жиі қойылатын сұрақтар")}</h2>
      <details><summary>{t("Do I need a wallet to try ShieldPay?", "Нужен ли кошелёк для знакомства с ShieldPay?")}</summary><p>{t("Demo Mode simulates payments. Testnet uses a separate external wallet.", "Демо-режим моделирует платежи. Для Testnet используется отдельный внешний кошелёк.")}</p></details>
      <details><summary>{t("Which payment details are visible to the customer?", "Какие реквизиты увидит покупатель?")}</summary><p>{t("The checkout displays your invoice title, recipient, amount, payment destination and status.", "Страница оплаты показывает название счёта, получателя, сумму, адрес и статус платежа.")}</p></details>
      <details><summary>{t("Can ShieldPay withdraw from my wallet?", "Может ли ShieldPay списывать средства из моего кошелька?")}</summary><p>{t("You approve transfers in your external wallet and keep control of the spending keys.", "Вы подтверждаете переводы во внешнем кошельке и сохраняете контроль над ключами.")}</p></details>
    </section>
  </main>;
}
