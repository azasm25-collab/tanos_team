"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Translate } from "@/lib/api";
import { Button, buttonClass } from "./ui/button";

export function DemoGuide({ t }: {t: Translate}) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const saved = Number(sessionStorage.getItem("shieldpay-demo-guide") ?? 0);
    if (Number.isInteger(saved) && saved >= 0 && saved <= 4) setStep(saved);
  }, []);
  const steps = [
    { href: "/app/merchant", title: t("Build a storefront", "Соберите витрину"), body: t("Create a store, add a product, then publish its Demo storefront.", "Создайте магазин, добавьте товар и опубликуйте демо-витрину.") },
    { href: "/app/invoices", title: t("Create an invoice and open checkout", "Создайте счёт и откройте оплату"), body: t("Copy its link or scan the QR code. Simulate and confirm the Demo payment.", "Скопируйте ссылку или отсканируйте QR-код. Смоделируйте и подтвердите демо-платёж.") },
    { href: "/app/analytics", title: t("Check the payment notification and revenue", "Проверьте уведомление и выручку"), body: t("Open the bell menu, then check the latest income on the cash-flow chart.", "Откройте уведомления, затем найдите новое поступление на графике.") },
    { href: "/app/privacy", title: t("Share a limited report", "Поделитесь отчётом с ограниченным доступом"), body: t("Preview selected fields, open the report as a recipient, then revoke the link.", "Проверьте выбранные поля, откройте отчёт как получатель и отзовите ссылку.") },
  ];
  const move = (index: number) => { setStep(index); sessionStorage.setItem("shieldpay-demo-guide", String(index)); };
  return <section className="surface form-card">
    <div className="panel-heading"><h2>{t("Guided demo", "Демо по шагам")}</h2>
      {step < steps.length ? <Button onClick={() => move(steps.length)}>{t("Hide guide", "Скрыть подсказки")}</Button> :
        <Button onClick={() => move(0)}>{t("Restart", "Начать заново")}</Button>}</div>
    {step < steps.length && <>
      <progress value={step + 1} max={steps.length} aria-label={t("Demo progress", "Ход демонстрации")}/>
      <strong>{steps[step].title}</strong><p>{steps[step].body}</p>
      <div className="action-row">
        <Link className={buttonClass("solid")} href={steps[step].href}>{t("Open workspace page", "Открыть раздел")}</Link>
        {step > 0 && <Button onClick={() => move(step - 1)}>{t("Previous", "Назад")}</Button>}
        <Button onClick={() => move(step + 1)}>{step === steps.length - 1 ? t("Finish", "Завершить") : t("Next step", "Следующий шаг")}</Button>
      </div>
    </>}
  </section>;
}
