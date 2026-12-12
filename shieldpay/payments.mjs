const SCALE = 100_000_000n;
export const MAX_AMOUNT = 2_100_000_000_000_000;
export const MAX_PARTICIPANTS = 20;
export const TOKEN_PATTERN = /^[a-f0-9]{32}$/;

export function token() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
        byte.toString(16).padStart(2, "0")).join("");
}

export function parseAmount(value) {
    const match = /^(\d{1,8})(?:\.(\d{1,8}))?$/.exec(String(value ?? "").trim());
    if (!match) throw new Error("Enter a positive amount with up to 8 decimal places.");
    const units = BigInt(match[1]) * SCALE + BigInt((match[2] ?? "").padEnd(8, "0"));
    if (units === 0n || units > BigInt(MAX_AMOUNT)) {
        throw new Error("Enter an amount between 0.00000001 and 21,000,000 ZEC.");
    }
    return Number(units);
}

export function zec(units) {
    const value = BigInt(units);
    const fraction = (value % SCALE).toString().padStart(8, "0").replace(/0+$/, "");
    return `${value / SCALE}${fraction ? "." + fraction : ""} ZEC`;
}

function titleOf(value) {
    const title = String(value ?? "").trim();
    if (!title || title.length > 120) throw new Error("Enter a reference of 1 to 120 characters.");
    return title;
}

export function splitAmount(amount, value) {
    const count = Number(value);
    if (!/^\d+$/.test(String(value)) || !Number.isInteger(count) ||
        count < 2 || count > MAX_PARTICIPANTS) {
        throw new Error(`Enter between 2 and ${MAX_PARTICIPANTS} participants.`);
    }
    if (count > amount) throw new Error("Each participant needs at least 0.00000001 ZEC.");
    const quotient = Math.floor(amount / count);
    return Array.from({ length: count }, (_, index) => quotient + Number(index < amount % count));
}

export function requestDraft(input) {
    const { kind } = input;
    if (!["request", "split", "checkout", "goal"].includes(kind)) throw new Error("Unknown request type.");
    const title = titleOf(input.title);
    const amount = parseAmount(input.amount);
    const amounts = kind === "split" ? splitAmount(amount, input.participants) : [amount];
    return { kind, title, amount, amounts };
}

export function createRecord(input, id, now = new Date().toISOString()) {
    const { kind, title, amount, amounts } = requestDraft(input);
    const note = String(input.note ?? "").trim();
    if (note.length > 1000) throw new Error("Private notes can contain up to 1,000 characters.");
    return {
        id, kind, title, amount, note, createdAt: now, payments: [],
        shares: amounts.map((amount) => ({ id: token(), amount })),
    };
}

export function activePayments(record) {
    return record.payments.filter((payment) => !payment.revertedAt);
}

export function received(record, shareId) {
    if (record.legacySettled) return record.amount;
    return activePayments(record)
        .filter((payment) => !shareId || payment.shareId === shareId)
        .reduce((total, payment) => total + payment.amount, 0);
}

export function applyPayment(record, action, now = new Date().toISOString()) {
    if (record.legacySettled) throw new Error("This previous record has no payment log to change.");
    const { id, shareId = "", type } = action;
    if (!TOKEN_PATTERN.test(id)) throw new Error("Invalid payment reference.");
    if (type === "undo") {
        const payment = record.payments.find((payment) => payment.id === id);
        if (!payment) throw new Error("Payment not found.");
        if (payment.revertedAt) return record;
        return {
            ...record,
            payments: record.payments.map((payment) =>
                payment.id === id ? { ...payment, revertedAt: now } : payment),
        };
    }
    if (type !== "pay") throw new Error("Unknown payment action.");
    if (record.payments.some((payment) => payment.id === id)) return record;
    const share = record.shares.find((share) => share.id === shareId);
    const wholeShare = record.kind === "split" || record.kind === "checkout";
    if (wholeShare && !share) throw new Error("Payment share not found.");
    if (!wholeShare && shareId) throw new Error("This request does not accept share payments.");
    const remaining = (share?.amount ?? record.amount) - received(record, shareId);
    const amount = wholeShare ? remaining : parseAmount(action.amount);
    if (amount <= 0) throw new Error("This amount has already been marked paid.");
    if (record.kind !== "goal" && amount > remaining) throw new Error("The payment exceeds the amount due.");
    if (received(record) + amount > MAX_AMOUNT) throw new Error("The total exceeds 21,000,000 ZEC.");
    return {
        ...record,
        payments: [...record.payments, { id, amount, shareId, paidAt: now, source: "manual" }],
    };
}

export function publicDetails(record, share) {
    return record.kind === "goal"
        ? { kind: "goal", title: record.title, amount: record.amount, received: received(record) }
        : { kind: "payment", title: record.title, amount: share.amount };
}

export function summary(records, now = new Date()) {
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const totals = { open: 0, due: 0n, paid: 0n };
    const seen = new Set();
    for (const record of records) {
        if (seen.has(record.id)) continue;
        seen.add(record.id);
        const remaining = Math.max(record.amount - received(record), 0);
        totals.open += Number(remaining > 0);
        totals.due += BigInt(remaining);
        for (const payment of activePayments(record)) {
            const date = new Date(payment.paidAt);
            if (date >= first && date < next) totals.paid += BigInt(payment.amount);
        }
    }
    return totals;
}
