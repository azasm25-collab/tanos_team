import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyPayment, createRecord, publicDetails, TOKEN_PATTERN } from "./payments.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const dataDirectory = process.env.SHIELDPAY_DATA || join(root, ".data");
const dataPath = join(dataDirectory, "payments.json");
const pendingPath = join(dataDirectory, "payments.pending.json");
const port = Number(process.env.PORT || 8080);
const host = process.env.SHIELDPAY_HOST || "127.0.0.1";
const state = existsSync(dataPath) ? JSON.parse(readFileSync(dataPath, "utf8")) : {};
const assets = /^(?:index\.html|auth\.(?:js|css)|firebase-(?:client|config)\.js|config\.json|app\.(?:js|css)|storage\.js|payments\.mjs|qr(?:-vendor)?\.js)$/;
const contentTypes = {
    html: "text/html", js: "text/javascript", mjs: "text/javascript",
    css: "text/css", json: "application/json",
};

function respond(response, status, body, type = "application/json") {
    response.writeHead(status, { "Content-Type": `${type}; charset=utf-8`,
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer" });
    response.end(type === "application/json" && typeof body !== "string" ? JSON.stringify(body) : body);
}

function save(owner, records) {
    mkdirSync(dataDirectory, { recursive: true });
    writeFileSync(pendingPath, JSON.stringify({ ...state, [owner]: records }), { mode: 0o600 });
    renameSync(pendingPath, dataPath);
    state[owner] = records;
}

async function readBody(request) {
    request.setEncoding("utf8");
    let data = "";
    for await (const chunk of request) {
        data += chunk;
        if (data.length > 8000) throw new Error("Request is too large.");
    }
    const body = JSON.parse(data);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request.");
    return body;
}

const server = createServer(async (request, response) => {
    let pathname;
    try {
        pathname = new URL(request.url, "http://localhost").pathname;
    } catch {
        return respond(response, 400, { error: "Invalid request URL." });
    }
    if (request.method === "GET" && pathname.startsWith("/api/public/")) {
        const id = pathname.slice("/api/public/".length);
        if (TOKEN_PATTERN.test(id)) {
            for (const records of Object.values(state)) {
                for (const record of records) {
                    const share = record.shares.find((share) => share.id === id);
                    if (share) return respond(response, 200, publicDetails(record, share));
                }
            }
        }
        return respond(response, 404, { error: "Payment link not found." });
    }
    if (pathname === "/api/records" || pathname.startsWith("/api/records/")) {
        const owner = (request.headers.authorization || "").match(/^Bearer ([a-f0-9]{32})$/)?.[1];
        if (!owner) return respond(response, 401, { error: "Organizer access is required." });
        if (request.method === "GET" && pathname === "/api/records") {
            return respond(response, 200, state[owner] ?? []);
        }
        if (request.method === "POST") {
            try {
                const body = await readBody(request);
                const records = state[owner] ?? [];
                if (pathname === "/api/records") {
                    if (!TOKEN_PATTERN.test(body.id)) throw new Error("Invalid request reference.");
                    const existing = records.find(({ id }) => id === body.id);
                    if (existing) return respond(response, 200, existing);
                    const record = createRecord(body, body.id);
                    save(owner, [record, ...records]);
                    return respond(response, 201, record);
                }
                const id = pathname.slice("/api/records/".length);
                const record = records.find((record) => record.id === id);
                if (!record) return respond(response, 404, { error: "Request not found." });
                const updated = applyPayment(record, body);
                if (updated !== record) save(owner, records.map((item) => item.id === id ? updated : item));
                return respond(response, 200, updated);
            } catch (error) {
                if (error.code) return respond(response, 500, { error: "Couldn't save. Check the server and try again." });
                return respond(response, 400, { error: error.message });
            }
        }
        return respond(response, 405, { error: "Method not allowed." });
    }
    const name = pathname === "/" || pathname === "/shieldpay/" ? "index.html"
        : pathname.replace(/^\/(shieldpay\/)?/, "");
    if ((request.method === "GET" || request.method === "HEAD") &&
        assets.test(name) && !name.split("/").some((part) => part.startsWith("."))) {
        try {
            const data = readFileSync(join(root, name), "utf8");
            const type = contentTypes[name.split(".").at(-1)] || "text/plain";
            if (request.method === "HEAD") {
                response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` }).end();
                return;
            }
            return respond(response, 200, data, type);
        } catch (error) {
            if (error.code !== "ENOENT") return respond(response, 500, { error: "Couldn't load this page." });
        }
    }
    return respond(response, 404, { error: "Page not found." });
});

server.listen(port, host, () => console.log(`ShieldPay listening on http://${host}:${port}/`));
