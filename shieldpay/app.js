import {
    parseAmount, publicDetails, received, requestDraft, splitAmount, summary, token, TOKEN_PATTERN, zec,
} from "./payments.mjs";
import { getPublicDetails, isFirebaseConfigured, watchOrganizer } from "./storage.js";
import { renderQr } from "./qr.js";

const $ = (id) => document.getElementById(id);
const views = {
    request: ["Create payment request", "Create payment request", "Payment requests"],
    split: ["Split a bill", "Create shares", "Split bills"],
    checkout: ["Checkout", "Create order", "Checkout history"],
    goal: ["Start a fundraiser", "Create fundraiser", "Fundraisers"],
};
const exampleTitles = { request: "Website invoice", split: "Dinner", checkout: "Order", goal: "Community fund" };
let view = "overview";
let store;
let records = [];
let legacy = { records: [], activity: [] };
let opened = new Set();
let currentCheckout;
let busy = false;
let createId;
let storageFailed = false;

function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
}

function action(label, callback) {
    const button = element("button", label, "ghost");
    button.type = "button";
    button.onclick = callback;
    return button;
}

function message(text = "", error = false) {
    $("message").textContent = text;
    $("message").dataset.error = String(error);
}

function renderRecipient(target, details, heading = "h3") {
    const card = element("div", undefined, "recipient-card");
    card.append(element(heading, details.title));
    card.append(element("strong", details.amount ? zec(details.amount) : "— ZEC", "payment-amount"));
    if (details.kind === "goal") {
        const progress = element("progress");
        progress.max = details.amount || 1;
        progress.value = details.received;
        progress.setAttribute("aria-label", "Fundraising progress");
        const percent = details.amount
            ? Number(BigInt(details.received) * 100n / BigInt(details.amount)) : 0;
        card.append(progress, element("p", `${zec(details.received)} raised · ${percent}% of goal`));
    }
    target.replaceChildren(card);
}

function linkFor(id) {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set("pay", id);
    return url.href;
}

async function renderPublic(id) {
    $("public-page").hidden = false;
    const target = $("recipient");
    target.textContent = "Loading payment request…";
    try {
        if (!TOKEN_PATTERN.test(id)) throw new Error("Payment link not found.");
        const details = await getPublicDetails(id);
        renderRecipient(target, details, "h1");
    } catch (error) {
        target.replaceChildren(element("h1", "Payment link unavailable"), element("p", error.message));
    }
}

async function copyLink(url, status) {
    try {
        await navigator.clipboard.writeText(url);
        status.textContent = "Link copied.";
    } catch {
        const input = element("input");
        input.readOnly = true;
        input.value = url;
        input.setAttribute("aria-label", "Payment link");
        status.replaceChildren(input);
        input.select();
        if (document.execCommand("copy")) status.textContent = "Link copied.";
    }
}

function paymentLink(card, id) {
    const url = linkFor(id);
    const qr = element("div", undefined, "qr");
    const actions = element("div", undefined, "actions");
    const link = element("a", "Open recipient link");
    const status = element("p", undefined, "message");
    status.setAttribute("role", "status");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(action("Copy link", () => copyLink(url, status)), link);
    card.append(qr, actions, status);
    try {
        renderQr(qr, url);
    } catch {
        status.textContent = "Couldn't generate a QR. Use the recipient link.";
    }
    return actions;
}

function currentInput() {
    return {
        kind: view, title: $("reference").value, amount: $("amount").value,
        participants: $("participants").value, note: $("notes").value,
    };
}

function renderPreview() {
    const input = currentInput();
    let amount = 0;
    try {
        amount = parseAmount(input.amount);
        if (view === "split") [amount] = splitAmount(amount, input.participants);
    } catch {
        amount = 0;
    }
    const record = { kind: view, title: input.title.trim() || exampleTitles[view], amount, payments: [] };
    renderRecipient($("preview"), publicDetails(record, { amount }));
}

function setProduct() {
    const product = $("products");
    const fixed = Boolean(product.value);
    $("amount").value = product.value;
    $("reference").value = fixed ? product.selectedOptions[0].textContent.split(" — ")[0] : "";
    $("amount").readOnly = fixed;
    renderPreview();
}

function resetForm() {
    $("create-form").reset();
    $("amount").readOnly = false;
    createId = undefined;
    if (views[view]) renderPreview();
}

function renderControls() {
    $("create").hidden = !views[view] || (view === "checkout" && Boolean(currentCheckout));
    $("checkout-order").hidden = view !== "checkout" || !currentCheckout;
    $("hero").hidden = $("stats").hidden = view !== "overview";
    $("records-panel").hidden = view === "trainer" || view === "activity";
    $("activity-panel").hidden = view !== "activity";
    $("trainer").hidden = view !== "trainer";
    $("products-field").hidden = view !== "checkout";
    $("notes-field").hidden = view === "checkout";
    $("participants-field").hidden = view !== "split";
    $("amount-label").textContent = view === "goal" ? "Goal (ZEC)" : "Amount (ZEC)";
    $("create-button").disabled = !store || busy || storageFailed;
    if (views[view]) {
        const [title, submit, list] = views[view];
        $("form-title").textContent = title;
        $("create-button").textContent = submit;
        $("records-title").textContent = list;
        renderPreview();
    } else {
        $("records-title").textContent = "Payment requests";
    }
    for (const button of document.querySelectorAll("nav button")) {
        const active = button.dataset.view === view;
        button.classList.toggle("active", active);
        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
        button.disabled = busy;
    }
}

function statusOf(record) {
    const total = received(record);
    if (total >= record.amount) return record.legacySettled ? "Settled" : "Paid · manual";
    return total ? "Partially paid · manual" : "Open";
}

function renderShare(record, share, index) {
    const card = element("div", undefined, "share");
    if (record.kind === "split") card.append(element("h3", `Share ${index + 1} · ${zec(share.amount)}`));
    const actions = paymentLink(card, share.id);
    if (record.kind === "split" || record.kind === "checkout") {
        const payment = record.payments.find((payment) => payment.shareId === share.id && !payment.revertedAt);
        const label = record.kind === "checkout" ? "Close order · manual" : "Mark paid · manual";
        actions.append(payment
            ? action("Undo paid mark", () => pay(record, { type: "undo", id: payment.id }))
            : action(label, () => pay(record, { type: "pay", id: token(), shareId: share.id })));
        card.append(element("p", payment ? "Paid · manual" : "Awaiting payment"));
    }
    return card;
}

function renderRecord(record) {
    const detail = element("details", undefined, "record");
    const total = received(record);
    detail.append(element("summary", `${record.title} · ${zec(record.amount)} · ${statusOf(record)}`));
    const show = () => {
        if (detail.children.length > 1 || record.kind === "legacy") return;
        detail.append(element("p", `${zec(total)} received · ${zec(Math.max(record.amount - total, 0))} remaining`));
        if (record.note) detail.append(element("p", `Private note: ${record.note}`));
        if (record.kind === "split") {
            const paid = record.shares.filter((share) => received(record, share.id) >= share.amount).length;
            detail.append(element("p", `${paid} of ${record.shares.length} shares paid`));
        }
        const grid = element("div", undefined, "share-list");
        grid.append(...record.shares.map((share, index) => renderShare(record, share, index)));
        detail.append(grid);
        if (record.kind === "goal" || record.kind === "request") renderContributions(detail, record, total);
    };
    detail.open = opened.has(record.id);
    if (detail.open) show();
    detail.addEventListener("toggle", () => {
        if (!detail.isConnected) return;
        if (detail.open) {
            opened.add(record.id);
            show();
        } else {
            opened.delete(record.id);
        }
    });
    return detail;
}

function renderContributions(detail, record, total) {
    if (record.kind === "goal" || total < record.amount) {
        const form = element("form");
        const label = element("label", record.kind === "goal" ? "Contribution (ZEC)" : "Payment (ZEC)");
        const amount = element("input");
        amount.id = `amount-${record.id}`;
        amount.inputMode = "decimal";
        label.htmlFor = amount.id;
        const submit = element("button", record.kind === "goal" ? "Add contribution · manual" : "Record payment · manual", "ghost");
        const actions = element("div", undefined, "actions");
        actions.append(submit);
        form.append(label, amount, actions);
        form.onsubmit = (event) => {
            event.preventDefault();
            pay(record, { type: "pay", id: token(), amount: amount.value });
        };
        detail.append(form);
    }
    if (!record.payments.length) return;
    const list = element("ul");
    for (const payment of record.payments.toReversed()) {
        const state = payment.revertedAt ? "Manual · undone" : "Manual";
        const row = element("li", `${zec(payment.amount)} · ${state} · ${time(payment.paidAt)}`);
        if (!payment.revertedAt) {
            row.append(action("Undo payment", () => pay(record, { type: "undo", id: payment.id })));
        }
        list.append(row);
    }
    detail.append(list);
}

function renderCheckout() {
    const target = $("checkout-order");
    const record = records.find((record) => record.id === currentCheckout);
    if (!record) {
        target.replaceChildren();
        return;
    }
    const card = element("div", undefined, "panel checkout-card");
    const preview = element("div");
    renderRecipient(preview, publicDetails(record, record.shares[0]), "h2");
    const share = renderShare(record, record.shares[0], 0);
    card.append(preview, share);
    if (received(record) >= record.amount) {
        const next = action("Next order", () => {
            currentCheckout = undefined;
            resetForm();
            render();
            $("products").focus();
        });
        next.className = "primary";
        card.append(next);
    }
    target.replaceChildren(card);
}

const time = (date) => new Date(date).toLocaleString();

function renderActivity() {
    const entries = [];
    for (const record of records) {
        entries.push([record.createdAt, `Created · ${record.title}`]);
        for (const payment of record.payments) {
            entries.push([payment.paidAt, `Manual payment · ${record.title} · ${zec(payment.amount)}`]);
            if (payment.revertedAt) {
                entries.push([payment.revertedAt, `Manual payment undone · ${record.title} · ${zec(payment.amount)}`]);
            }
        }
    }
    entries.sort(([a], [b]) => b.localeCompare(a));
    const rows = [...entries.map(([date, text]) => `${time(date)} · ${text}`), ...legacy.activity];
    $("activity").replaceChildren(...(rows.length ? rows : ["No activity yet."]).map((row) => element("li", row)));
}

function render() {
    renderControls();
    const allRecords = [...records, ...legacy.records];
    const totals = summary(allRecords);
    $("stat-open").textContent = String(totals.open);
    $("stat-due").textContent = zec(totals.due);
    $("stat-paid").textContent = zec(totals.paid);
    const visible = allRecords.filter((record) => view === "overview" || record.kind === view ||
        (view === "request" && record.kind === "legacy"));
    $("records").replaceChildren(...(visible.length
        ? visible.map(renderRecord) : [element("p", "No saved requests yet.")]));
    renderCheckout();
    renderActivity();
}

function saveInView(record) {
    records = [record, ...records.filter((previous) => previous.id !== record.id)]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function save(operation, success) {
    if (busy || !store || storageFailed) return;
    const activeStore = store;
    busy = true;
    renderControls();
    message("Saving…");
    try {
        const record = await operation(activeStore);
        if (store === activeStore) {
            saveInView(record);
            success(record);
        }
    } catch (error) {
        if (store === activeStore) message(error.message, true);
    } finally {
        busy = false;
        render();
    }
}

function pay(record, payment) {
    return save((storage) => storage.pay(record.id, payment), () => {
        message(payment.type === "undo" ? "Manual payment undone." : "Manual payment saved.");
    });
}

function readLegacy() {
    try {
        const old = JSON.parse(localStorage.getItem("zcash-reference-shieldpay") || "null");
        return {
            records: (old?.rows ?? []).filter((row) => Array.isArray(row) && row.length >= 3).flatMap((row, index) => {
                try {
                    const [title, decimal, status] = row;
                    return [{
                        id: `legacy-${index}`, kind: "legacy", title: String(title),
                        amount: parseAmount(decimal), legacySettled: status === "Settled", payments: [],
                    }];
                } catch {
                    return [];
                }
            }),
            activity: (old?.activity ?? []).map(String),
        };
    } catch {
        return { records: [], activity: [] };
    }
}

const scenarios = {
    full: [{ label: "Simulate full payment", amount: 100_000_000 }],
    partial: [{ label: "Simulate partial payment", amount: 40_000_000 }],
    expired: [{ label: "Simulate deadline passing", expired: true }, { label: "Simulate late payment", amount: 100_000_000 }],
};
let step = 0;

function renderSimulation() {
    const timeline = scenarios[$("scenario").value];
    const events = timeline.slice(0, step);
    const amount = events.reduce((total, event) => total + (event.amount ?? 0), 0);
    const expired = events.some((event) => event.expired);
    const state = amount === 100_000_000 ? (expired ? "Paid late" : "Paid")
        : amount ? "Partially paid" : expired ? "Expired" : "Open";
    const labels = {
        "Simulate full payment": "Full payment received",
        "Simulate partial payment": "Partial payment received",
        "Simulate deadline passing": "Payment deadline passed",
        "Simulate late payment": "Late payment received",
    };
    const history = element("ul");
    history.append(...events.map((event) => element("li",
        `Simulation · ${labels[event.label]}${event.amount ? ` · ${zec(event.amount)}` : ""}`)));
    $("simulation-result").replaceChildren(
        element("h2", "Simulated request"),
        element("p", `Received ${zec(amount)} · Remaining ${zec(100_000_000 - amount)}`),
        element("p", `Status: ${state} · Simulation`),
        element("h3", "Scenario history"),
        events.length ? history : element("p", "No simulated events yet."),
    );
    $("simulate").disabled = step >= timeline.length;
    $("simulate").textContent = timeline[step]?.label ?? "Scenario complete";
}

async function prepareOrganizer() {
    $("organizer").hidden = false;
    $("storage-mode").textContent = isFirebaseConfigured ? "Firebase" : "Local server";
    if (isFirebaseConfigured) {
        $("google-sign-in").hidden = false;
        const auth = element("script");
        auth.src = "./auth.js";
        document.head.append(auth);
    }
    for (const button of document.querySelectorAll("nav button")) {
        button.onclick = () => {
            if (busy || view === button.dataset.view) return;
            view = button.dataset.view;
            resetForm();
            render();
        };
    }
    $("create-form").oninput = () => {
        if (!busy) createId = undefined;
        renderPreview();
    };
    $("products").onchange = setProduct;
    $("create-form").onsubmit = (event) => {
        event.preventDefault();
        if (busy || (view === "checkout" && currentCheckout)) return;
        const input = currentInput();
        try {
            requestDraft(input);
            createId ??= token();
            save((storage) => storage.create(input, createId), (record) => {
                if (record.kind === "checkout") currentCheckout = record.id;
                else opened.add(record.id);
                resetForm();
                message("Request saved.");
            });
        } catch (error) {
            message(error.message, true);
        }
    };
    $("scenario").onchange = $("reset-scenario").onclick = () => {
        step = 0;
        renderSimulation();
    };
    $("simulate").onclick = () => {
        if (step < scenarios[$("scenario").value].length) step++;
        renderSimulation();
    };
    renderSimulation();
    render();
    try {
        await watchOrganizer(async (storage) => {
            store = storage;
            records = [];
            opened = new Set();
            currentCheckout = undefined;
            storageFailed = true;
            legacy = isFirebaseConfigured && storage ? { records: [], activity: [] } : readLegacy();
            message(storage ? "Loading saved requests…" : "Sign in to manage saved requests.");
            render();
            if (!storage) return;
            try {
                const loaded = await storage.list();
                if (store !== storage) return;
                records = loaded.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
                storageFailed = false;
                message();
            } catch (error) {
                if (store === storage) message(error.message, true);
            }
            render();
        });
    } catch (error) {
        message(error.message, true);
    }
}

const params = new URLSearchParams(location.search);
if (params.has("pay")) renderPublic(params.get("pay"));
else prepareOrganizer();
