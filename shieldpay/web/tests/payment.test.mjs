import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const base = process.env.SHIELDPAY_E2E_URL || "http://localhost:3000";

test("merchant and public payer complete a Demo invoice and revoke a report", async () => {
  const browser = await chromium.launch({
    executablePath: process.env.SHIELDPAY_CHROMIUM,
    args: ["--disable-dev-shm-usage"],
  });
  try {
    const owner = await browser.newContext();
    const payer = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const dashboard = await owner.newPage();
    const checkout = await payer.newPage();
    const name = "Browser invoice " + randomUUID().slice(0, 8);

    await dashboard.goto(base);
    await dashboard.getByRole("button", { name: "Launch demo" }).click();
    await dashboard.getByRole("heading", { name: "Cash flow" }).waitFor();
    await dashboard.locator(".recharts-area-curve").first().waitFor();
    await dashboard.getByLabel("Analytics period").selectOption("7");
    await dashboard.getByText("Last 7 days", { exact: true }).first().waitFor();
    await dashboard.keyboard.press("Control+k");
    await dashboard.getByRole("textbox", { name: "Global search" }).fill("Invoices");
    await dashboard.getByRole("dialog").getByRole("link", { name: "Invoices" }).click();
    await dashboard.getByLabel("Invoice title").fill(name);
    await dashboard.getByLabel("Amount (ZEC)").fill("2.5");
    await dashboard.getByLabel("Private description").fill("Private owner data");
    await dashboard.getByRole("button", { name: "Create payment link" }).click();
    await dashboard.getByRole("img", { name: "Payment QR code" }).waitFor();
    const link = await dashboard.getByRole("link", { name: "Open checkout" }).getAttribute("href");
    await checkout.goto(base + link);
    await checkout.getByRole("heading", { name }).waitFor();
    assert.equal(await checkout.getByText("Private owner data").count(), 0);
    await checkout.getByRole("button", { name: "Simulate payment" }).click();
    await checkout.getByRole("button", { name: "Confirm demo payment" }).click();
    await checkout.getByText("Paid", { exact: true }).waitFor();

    const row = dashboard.getByRole("row", { name: new RegExp(name) });
    await row.getByText("Paid", { exact: true }).waitFor({ timeout: 15000 });
    const pdf = await owner.request.get(base + await row.getByRole("link", { name: "PDF" }).getAttribute("href"));
    assert.equal(pdf.status(), 200);
    assert.equal((await pdf.body()).subarray(0, 4).toString(), "%PDF");
    await dashboard.getByRole("link", { name: "Transactions", exact: true }).click();
    await dashboard.getByRole("heading", { name: "Transaction history" }).waitFor();
    await dashboard.getByRole("cell", { name, exact: true }).waitFor();
    await dashboard.getByRole("link", { name: "Wallet", exact: true }).click();
    await dashboard.getByRole("link", { name: "Send ZEC", exact: true }).click();
    await dashboard.getByLabel("Transfer reference").fill("Demo hosting");
    await dashboard.getByLabel("Amount (ZEC)").fill("0.25");
    await dashboard.getByRole("button", { name: "Record Demo transfer" }).click();
    await dashboard.getByText("Demo transfer recorded", { exact: true }).waitFor();
    await dashboard.getByRole("link", { name: "Transaction history", exact: true }).click();
    await dashboard.getByRole("row", { name: /Demo hosting/ }).getByText("-0.25 ZEC").waitFor();

    await dashboard.getByRole("link", { name: "Privacy center", exact: true }).click();
    await dashboard.getByRole("button", { name: "Create disclosure link" }).click();
    const reportLink = await dashboard.getByRole("textbox", { name: "Disclosure URL" }).inputValue();
    await checkout.goto(reportLink);
    await checkout.getByText("Total received (ZEC)").waitFor();
    assert.equal(await checkout.getByText("Paid invoices", { exact: true }).count(), 0);
    await dashboard.getByRole("button", { name: "Access log" }).click();
    await dashboard.getByRole("button", { name: "Revoke", exact: true }).click();
    await checkout.reload();
    await checkout.getByText("This report link is unavailable.").waitFor();

    await dashboard.getByRole("link", { name: "Settings", exact: true }).click();
    await dashboard.getByRole("button", { name: "Switch to light" }).click();
    assert.equal(await dashboard.locator("html").getAttribute("data-theme"), "light");
    await dashboard.getByRole("button", { name: "English → Русский" }).click();
    await dashboard.getByRole("heading", { name: "Настройки", exact: true }).waitFor();
    assert.equal(await dashboard.locator("html").getAttribute("lang"), "ru");
  } finally { await browser.close(); }
});
