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
    const owner = await browser.newContext({ locale: "en-US" });
    const payer = await browser.newContext({ locale: "en-US", viewport: { width: 390, height: 844 } });
    const dashboard = await owner.newPage();
    const checkout = await payer.newPage();
    const name = "Browser invoice " + randomUUID().slice(0, 8);

    await dashboard.goto(base);
    await dashboard.getByRole("button", { name: "Launch demo" }).click();
    await dashboard.getByRole("heading", { name: "Cash flow" }).waitFor();
    const checkNavigation = async () => {
      const sidebar = dashboard.getByRole("navigation", {name:"Workspace navigation"});
      await sidebar.getByRole("link", {name:"Invoices", exact:true}).waitFor();
      assert.equal(await sidebar.getByText(/^tools$/i).count(), 0);
      for (const page of ["privacy", "assistant", "automation", "developer"]) {
        assert.equal(await sidebar.locator(`a[href="/app/${page}"]`).count(), 0);
      }
    };
    await checkNavigation();
    await dashboard.setViewportSize({ width: 320, height: 844 });
    assert.ok(await dashboard.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await dashboard.getByRole("navigation", {name:"Quick navigation"}).getByRole("link", {name:"Overview"}).waitFor();
    await dashboard.getByRole("button", {name:"More", exact:true}).click();
    await checkNavigation();
    await dashboard.keyboard.press("Escape");
    await dashboard.setViewportSize({ width: 1280, height: 850 });
    await dashboard.locator(".recharts-area-curve").first().waitFor();
    await Promise.all([
      dashboard.waitForResponse(response => response.url().includes("workspace?") && response.url().includes("days=7")),
      dashboard.getByLabel("Analytics period").selectOption("7"),
    ]);
    await dashboard.keyboard.press("Control+k");
    await dashboard.getByRole("textbox", { name: "Global search" }).fill("Invoices");
    await dashboard.getByRole("dialog").getByRole("link", { name: "Invoices" }).click();
    await dashboard.getByLabel("Invoice title").fill(name);
    await dashboard.getByLabel("Amount (ZEC)").fill("2.5");
    await dashboard.getByLabel("Private description").fill("Private owner data");
    await dashboard.getByRole("button", { name: "Create payment link" }).click();
    await dashboard.getByRole("img", { name: "Payment QR code" }).waitFor();
    const link = await dashboard.getByRole("link", { name: "Open checkout" }).getAttribute("href");
    const editor = dashboard.locator(".invoice-editor");
    assert.equal(await editor.locator(".ticket-request code").textContent(), new URL(link, base).href);
    assert.equal(await editor.getByText("Private owner data").count(), 0);
    for (const width of [1440, 1024, 841, 840, 390, 320]) {
      await dashboard.setViewportSize({ width, height: 900 });
      const form = await editor.locator(".form-card").boundingBox();
      const ticket = await editor.locator(".payment-ticket").boundingBox();
      const qr = await editor.locator("img.qr").boundingBox();
      assert.ok(form && ticket && qr);
      assert.equal(qr.width, 228);
      assert.equal(qr.height, 228);
      assert.ok(form.width <= 568 && ticket.width <= 408);
      assert.equal(ticket.y >= form.y + form.height, width <= 840);
      assert.ok(await dashboard.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await dashboard.setViewportSize({width:1280,height:850});
    const stream = checkout.waitForResponse(result => result.url().endsWith("/events") && result.ok());
    await checkout.goto(base + link);
    await checkout.getByRole("heading", { name }).waitFor();
    await checkout.getByLabel("Demo payment scenario").selectOption("partial");
    await checkout.getByRole("button", {name:"Simulate payment"}).click();
    await checkout.getByRole("button", {name:"Confirm demo payment"}).click();
    await checkout.getByText("Underpaid", {exact:true}).waitFor();
    await editor.getByText("1.25 ZEC", {exact:true}).waitFor({timeout:18000});
    await checkout.getByLabel("Demo payment scenario").selectOption("exact");
    assert.match((await stream).headers()["content-type"], /^text\/event-stream/);
    assert.equal(await checkout.getByText("Private owner data").count(), 0);
    await checkout.getByRole("button", { name: "Simulate payment" }).click();
    await checkout.getByRole("button", { name: "Confirm demo payment" }).click();
    await checkout.getByText("Paid", { exact: true }).waitFor();

    const row = dashboard.getByRole("row", { name: new RegExp(name) });
    await row.getByText("Paid", { exact: true }).waitFor({ timeout: 15000 });
    assert.equal(await editor.locator("img.qr, [download]").count(), 0);
    const pdf = await owner.request.get(base + await row.getByRole("link", { name: "PDF" }).getAttribute("href"));
    assert.equal(pdf.status(), 200);
    assert.equal((await pdf.body()).subarray(0, 4).toString(), "%PDF");
    await dashboard.getByRole("link", { name: "Transactions", exact: true }).click();
    await dashboard.getByRole("heading", { name: "Transaction history" }).waitFor();
    await dashboard.getByRole("cell", { name, exact: true }).first().waitFor();
    const download = dashboard.waitForEvent("download");
    const request = dashboard.waitForRequest("**/api/export.csv?*");
    await dashboard.getByRole("button", {name:"CSV", exact:true}).click();
    assert.ok((await request).headers()["x-shieldpay-workspace"]);
    assert.equal(await (await download).failure(), null);
    await dashboard.getByRole("link", { name: "Wallet", exact: true }).click();
    await dashboard.getByRole("link", { name: "Send ZEC", exact: true }).click();
    await dashboard.getByLabel("Transfer reference").fill("Demo hosting");
    await dashboard.getByLabel("Amount (ZEC)").fill("0.25");
    await dashboard.getByRole("button", { name: "Record Demo transfer" }).click();
    await dashboard.getByText("Demo transfer recorded", { exact: true }).waitFor();
    await dashboard.getByRole("link", { name: "Transaction history", exact: true }).click();
    await dashboard.getByRole("row", { name: /Demo hosting/ }).getByText("-0.25 ZEC").waitFor();

    await dashboard.keyboard.press("Control+k");
    await dashboard.getByRole("textbox", {name:"Global search"}).fill("Privacy center");
    await dashboard.getByRole("dialog").getByRole("link", {name:"Privacy center", exact:true}).click();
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
    assert.equal(await dashboard.locator("html").getAttribute("data-theme"), "light");
    await dashboard.getByRole("button", { name: "Switch to dark" }).click();
    assert.equal(await dashboard.locator("html").getAttribute("data-theme"), "dark");
    await dashboard.getByRole("button", { name: "Switch to light" }).click();
    assert.equal(await dashboard.locator("html").getAttribute("data-theme"), "light");
    await dashboard.getByLabel("Language", { exact: true }).selectOption("ru");
    await dashboard.getByRole("heading", { name: "Настройки", exact: true }).waitFor();
    assert.equal(await dashboard.locator("html").getAttribute("lang"), "ru");
    await dashboard.getByLabel("Язык", { exact: true }).selectOption("kk");
    await dashboard.getByRole("heading", { name: "Баптаулар", exact: true }).waitFor();
    assert.equal(await dashboard.locator("html").getAttribute("lang"), "kk");
  } finally { await browser.close(); }
});

test("storefront cart and touch POS settle independently", async () => {
  const browser = await chromium.launch({ executablePath: process.env.SHIELDPAY_CHROMIUM, args: ["--disable-dev-shm-usage"] });
  try {
    const owner = await browser.newContext({ locale: "en-US", viewport: { width: 1024, height: 768 } });
    const buyer = await browser.newContext({ locale: "en-US", viewport: { width: 390, height: 844 }, hasTouch: true });
    const admin = await owner.newPage();
    await admin.goto(base);
    await admin.getByRole("button", { name: "Launch demo" }).click();
    await admin.getByRole("heading", { name: "Cash flow" }).waitFor();
    await admin.getByRole("link", { name: "Merchant portal", exact: true }).click();
    await admin.getByLabel("Store name").fill("North Café");
    await admin.getByRole("button", { name: "Add store" }).click();
    const store = admin.locator("section").filter({ has: admin.getByRole("heading", { name: "North Café", exact: true }) });
    await store.getByLabel("Product or service").fill("Coffee beans");
    await store.getByLabel("Category", { exact: true }).fill("Coffee");
    await store.getByLabel("Price (ZEC)").fill("0.5");
    await store.getByRole("button", { name: "Add to catalog" }).click();
    await store.getByText("Coffee beans · 0.5 ZEC").waitFor();
    await store.getByLabel("Publish storefront").check();
    await store.getByRole("button", { name: "Save storefront" }).click();
    await store.getByText("Discount codes", { exact: true }).click();
    await store.getByLabel("Code", { exact: true }).fill("DEMO25");
    await store.getByLabel("Discount (%)").fill("25");
    await store.getByRole("button", { name: "Save code" }).click();
    await store.getByText("DEMO25 · 25%").waitFor();
    const href = await store.getByRole("link", { name: "Open store" }).getAttribute("href");
    const checkout = await buyer.newPage();
    await checkout.goto(base + href);
    await checkout.getByRole("button", { name: "Add to cart" }).click();
    await checkout.getByRole("button", { name: "Add one Coffee beans" }).click();
    await checkout.getByLabel("Discount code").fill("DEMO25");
    await checkout.getByRole("button", { name: "Continue to Demo checkout" }).click();
    await checkout.getByText("2 × Coffee beans · 0.5 ZEC").waitFor();
    await checkout.getByText("0.75 ZEC", { exact: true }).first().waitFor();
    await checkout.getByRole("button", { name: "Simulate payment" }).click();
    await checkout.getByRole("button", { name: "Confirm demo payment" }).click();
    await checkout.getByText("Paid", { exact: true }).waitFor();
    await buyer.setOffline(true);
    await checkout.getByText("Offline · Payment status unavailable").waitFor();
    assert.equal(await checkout.getByText("Paid", { exact: true }).count(), 0);
    await buyer.setOffline(false);

    await admin.getByRole("link", { name: "Point of sale", exact: true }).click();
    await admin.getByRole("button", { name: "2", exact: true }).click();
    await admin.getByRole("button", { name: "Create payment link" }).click();
    await admin.getByRole("img", { name: "Payment QR code" }).waitFor();
    await admin.getByRole("button", { name: "Simulate payment" }).click();
    await admin.getByRole("button", { name: "Confirm demo payment" }).click();
    await admin.getByRole("link", { name: "Download receipt" }).waitFor();
    await admin.getByRole("button", { name: "Next payment" }).click();
    await admin.getByRole("button", { name: "Create payment link" }).waitFor();
  } finally { await browser.close(); }
});

test("landing, onboarding and checkout preserve the language and recover after going offline", async () => {
  const browser = await chromium.launch({executablePath: process.env.SHIELDPAY_CHROMIUM, args: ["--disable-dev-shm-usage"]});
  try {
    const context = await browser.newContext({locale: "kk-KZ"});
    const page = await context.newPage();
    await page.goto(base);
    await page.getByRole("heading", {name: /Қаражатыңыз/}).waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "kk");
    await page.getByRole("link", {name: "Бастау", exact: true}).click();
    await page.getByRole("heading", {name: "Аккаунт ашу"}).waitFor();
    await page.goBack();

    await page.getByRole("combobox", {name: "Тіл"}).selectOption("ru");
    await page.getByRole("heading", {name: /Ваши деньги/}).waitFor();
    await page.getByRole("button", {name: "Симулировать оплату"}).click();
    await page.getByRole("button", {name: "Подтвердить демо-платёж"}).click();
    await page.getByRole("link", {name: "Изучить возможности"}).click();
    assert.equal(new URL(page.url()).hash, "#features");
    await page.getByText("Нужен ли кошелёк для знакомства с ShieldPay?").click();
    await page.getByText(/Для Testnet используется отдельный внешний кошелёк/).waitFor();

    await page.getByRole("combobox", {name: "Язык"}).selectOption("en");
    await page.getByRole("button", {name: "Launch demo"}).click();
    await page.getByRole("heading", {name: "Cash flow"}).waitFor();
    await page.goto(base + "/app/settings");
    await page.getByRole("combobox", {name: "Language"}).selectOption("kk");
    await page.reload();
    await page.getByRole("heading", {name: "Баптаулар"}).waitFor();

    const created = await context.request.post(base + "/api/invoices", {
      data: {title: "Language and offline", amount: "2.5"},
    });
    assert.equal(created.status(), 201);
    await page.goto(base + "/checkout/" + (await created.json()).public_id);
    await page.getByRole("button", {name: "Төлемді модельдеу"}).waitFor();
    const accepted = page.waitForResponse(response => response.url().endsWith("/simulate"));
    await page.getByRole("button", {name: "Төлемді модельдеу"}).click();
    assert.equal((await accepted).status(), 200);
    await page.getByRole("button", {name: "Демо төлемді растау"}).waitFor();
    await context.setOffline(true);
    await page.getByText("Байланыс жоқ · Төлем күйі қолжетімсіз").waitFor();
    await page.getByRole("button", {name: "Демо төлемді растау"}).waitFor({state: "hidden"});
    await context.setOffline(false);
    await page.route("**/simulate", async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort("failed");
    }, {times: 1});
    await page.getByRole("button", {name: "Демо төлемді растау"}).click();
    await page.getByRole("button", {name: "Демо төлемді қайталау"}).click();
    await page.getByRole("link", {name: "Түбіртекті жүктеу"}).waitFor();
  } finally { await browser.close(); }
});

test("an invited cashier switches workspaces and sees only register actions", async () => {
  const browser = await chromium.launch({executablePath: process.env.SHIELDPAY_CHROMIUM, args: ["--disable-dev-shm-usage"]});
  try {
    const owner = await browser.newContext({locale: "en-US"});
    const cashier = await browser.newContext({locale: "en-US"});
    const suffix = randomUUID().slice(0, 8);
    const ownerEmail = `owner-${suffix}@example.test`;
    const cashierEmail = `cashier-${suffix}@example.test`;
    const ownerPage = await owner.newPage();
    const cashierPage = await cashier.newPage();
    for (const [page, email] of [[ownerPage, ownerEmail], [cashierPage, cashierEmail]]) {
      await page.goto(base + "/register");
      await page.getByLabel("Email", {exact: true}).fill(email);
      await page.getByLabel(/Password/).fill("test-password-123");
      await page.getByRole("button", {name: "Create account", exact: true}).click();
      await page.getByRole("heading", {name: "Cash flow"}).waitFor();
      await page.getByRole("link", {name: "Account settings", exact: true}).click();
      await page.getByRole("heading", {name: "Team and workspaces"}).waitFor();
    }
    await ownerPage.getByLabel("Invitee email").fill(cashierEmail);
    await ownerPage.getByRole("button", {name: "Create invitation"}).click();
    const code = ownerPage.getByLabel(/Send this single-use code/);
    await code.waitFor();
    await cashierPage.getByLabel("Invitation code").fill(await code.inputValue());
    await cashierPage.getByRole("button", {name: "Accept invitation"}).click();
    await cashierPage.getByRole("option", {name: ownerEmail + " · Cashier"}).waitFor({state: "attached"});
    await cashierPage.getByLabel("Active workspace").selectOption({label: ownerEmail + " · Cashier"});
    await cashierPage.locator(".workspace-label").getByText(ownerEmail, {exact:true}).waitFor();
    await cashierPage.getByRole("navigation", {name: "Workspace navigation"}).getByRole("link", {name: "Point of sale"}).click();
    await cashierPage.getByRole("heading", {name: "Register", exact: true}).waitFor();
    await cashierPage.goto(base + "/app/developer");
    await cashierPage.getByText("Your workspace role does not allow this page.").waitFor();
    await cashierPage.goto(base + "/app/overview");
    await cashierPage.waitForURL("**/app/pos");
    await ownerPage.reload();
    await ownerPage.getByLabel("Cashier", {exact:true}).selectOption("accountant");
    await ownerPage.getByLabel("Accountant", {exact:true}).waitFor();
    await cashierPage.goto(base + "/app/invoices");
    await cashierPage.getByLabel("Search invoices").waitFor();
    assert.equal(await cashierPage.locator(".invoice-editor").count(), 0);
    assert.equal(await cashierPage.getByRole("link", {name:"New invoice"}).count(), 0);
    await cashierPage.goto(base + "/app/receive");
    await cashierPage.getByText("Your workspace role does not allow this page.").waitFor();
  } finally { await browser.close(); }
});

test("failed session, invalid range and rejected Demo payment recover", async () => {
  const browser = await chromium.launch({executablePath: process.env.SHIELDPAY_CHROMIUM});
  try {
    const page = await browser.newPage({locale:"en-US", viewport:{width:390,height:844}});
    await page.goto(base);
    for (const name of ["Simulate payment", "Confirm demo payment", "Reset preview"]) {
      await page.getByRole("button", {name, exact:true}).click();
    }
    await page.getByRole("button", {name:"Switch theme"}).click();
    await page.locator('html[data-theme="dark"]').waitFor();
    await page.getByRole("button", {name:"Launch demo"}).click();
    await page.getByRole("heading", {name:"Cash flow"}).waitFor();
    await page.route("**/api/auth/me", route => route.fulfill({status:503, json:{detail:"Session unavailable"}}), {times:1});
    await page.reload();
    await page.getByText("Session unavailable").waitFor();
    assert.equal(await page.locator(".app-layout").count(), 0);
    await page.getByRole("button", {name:"Retry", exact:true}).click();
    await page.getByRole("heading", {name:"Cash flow"}).waitFor();
    await page.getByLabel("From (UTC)").fill("2026-01-03");
    await page.getByLabel("Through (UTC)").fill("2026-01-02");
    await page.getByRole("button", {name:"Apply", exact:true}).click();
    await page.getByText(/Choose up to 366 days/).waitFor();
    await page.getByLabel("Through (UTC)").fill("2026-01-10");
    const filtered = page.waitForResponse(r => r.url().includes("start=2026-01-03") && r.ok());
    await page.getByRole("button", {name:"Apply", exact:true}).click();
    await filtered;
    const created = await page.request.post(base + "/api/invoices", {data:{title:"Retry payment",amount:"21000000"}});
    assert.equal(created.status(), 201);
    await page.goto(base + "/checkout/" + (await created.json()).public_id);
    await page.getByLabel("Demo payment scenario").selectOption("over");
    await page.getByRole("button", {name:"Simulate payment"}).click();
    await page.getByText(/exceed the Zcash supply/).waitFor();
    assert.equal(await page.getByLabel("Demo payment scenario").inputValue(), "exact");
    await page.reload();
    await page.getByRole("button", {name:"Simulate payment"}).click();
    await page.getByRole("button", {name:"Confirm demo payment"}).waitFor();
  } finally { await browser.close(); }
});
