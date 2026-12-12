# ShieldPay

**Your money. Your privacy. Your control.**

ShieldPay helps a merchant issue a Zcash invoice, deliver a checkout link, see settlement and share selected financial metrics with an accountant. Demo Mode runs offline after dependency installation. Testnet Mode uses the configured Zebra and Zallet infrastructure.

## Start with Docker Compose

Run from the `shieldpay` directory.

```powershell
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Generate separate random values for `POSTGRES_PASSWORD` and `SHIELDPAY_SECRET`, then enter them in `.env`. Run `docker compose up --build` and open [ShieldPay](http://localhost:3000). Select **Launch demo**. Compose binds the frontend to localhost and keeps PostgreSQL and the API on its private network. Open [Swagger](http://localhost:3000/api/docs) or [OpenAPI JSON](http://localhost:3000/api/openapi.json).

## Start locally without Docker

Python 3.13, Node.js 24 and npm are the reference versions. The local backend defaults to `shieldpay/backend/shieldpay-local.db` (SQLite). Set `DATABASE_URL` to use PostgreSQL. Keep the same `SHIELDPAY_SECRET` across launches so existing sessions and encrypted data remain readable.

Start the backend in terminal 1 from the repository root.

```powershell
cd shieldpay/backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:SHIELDPAY_SECRET = '<paste a random secret of at least 32 bytes>'
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn shieldpay.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

Start the frontend in terminal 2 from the repository root.

```powershell
cd shieldpay/web
npm.cmd ci
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000). Use the exact frontend origin set in `APP_ORIGIN` when using a different hostname or port. Set `API_INTERNAL_URL` before building or starting Next.js if the API listens elsewhere. Start a production frontend with `npm.cmd run build` followed by `npm.cmd run start`. Unix shells use `.venv/bin/python`, `export SHIELDPAY_SECRET=...` and `npm`.

The earlier Node/Firebase prototype and its launch instructions remain in [LEGACY.md](LEGACY.md). Its storage is independent of the new application.

## Try the payment flow

1. Launch Demo Mode and open **New invoice**. Use a reference, an amount such as `2.5` and a displayed recipient.
2. Open or copy the checkout link. A second browser or incognito tab can use it without an account. The Demo QR opens the checkout. A Testnet QR encodes the wallet payment request.
3. Select **Simulate payment**. Confirming appears immediately. Select **Confirm demo payment**. Choose a partial or excess amount to see Underpaid or Overpaid. A partial payment can be topped up.
4. The organizer sees the updated status and the transaction on refresh or during the dashboard’s polling cycle. Download the PDF from the settled invoice row.
5. In **Privacy center**, choose one or more metrics, create a report link, open it in the second browser, then inspect the access log and revoke the link.

A newly launched Demo session adds eight example entries and one pending invoice. Each 12-hour Demo session has its own data. Registered accounts start empty. The USD, EUR and KZT values use fixed illustrative rates. The Testnet dashboard totals confirmed invoice receipts. The external wallet shows the spendable balance.

## Testnet configuration and verification

1. Run a [Zebra release](https://github.com/ZcashFoundation/zebra/releases) and a [Zallet release](https://github.com/zcash/zallet/releases) compatible with the active public Testnet upgrade. Follow [the Zebra integration guide](https://zebra.zfnd.org/user/zallet.html) and [Zallet wallet setup](https://zcash.github.io/zallet/guide/setup.html). Keep both RPC services on a private interface or network. Zebra's Testnet genesis and the matching synchronized wallet tip are verified by the adapter.
2. In a dedicated Zallet wallet import a Sapling extended full viewing key using the documented `z_importviewingkey` method, or provision a watch-only account and receiving addresses supported by that Zallet release. Use `z_listaccounts` to find its UUID and tracked addresses. Keep the spending wallet separate. ShieldPay accepts standalone Sapling addresses and Unified Addresses with shielded-only receivers when the configured account tracks them. The documented Sapling viewing-key import path is available for testing. Viewing keys are provisioned directly in Zallet.
3. Set `ZEBRA_RPC_URL`, `ZCASH_RPC_URL`, `ZCASH_RPC_USER`, `ZCASH_RPC_PASSWORD` and `ZALLET_ACCOUNT_UUID`. Set `SHIELDPAY_TESTNET_EMAIL` to the registered operator account. Set `ZCASH_POLL_SECONDS=30` for periodic reconciliation or leave it at `0` for on-demand checks. The default settlement threshold is two confirmations.
4. Sign in as the operator, switch to **Testnet Mode**, and enter a fresh receiving address that the watch-only account tracks. Open the generated ZIP-321 URI in a compatible Testnet wallet and review the fee there. Transfer test ZEC only after approving the payment in that wallet. If the wallet does not register the URI scheme, scan the QR or use its import-payment-request option.
5. Use **Check Testnet status** on the checkout or **Check wallet** on the invoice. Settlement uses outputs in the configured receiving account and verifies the recipient, output index and integer zatoshis. A scan is applied only after a complete result. Subsequent scans can reverse the recorded state after a chain reorganization.

The adapter uses Zebra `getblockchaininfo`, `getblockhash`, `z_validateaddress` and `z_listunifiedreceivers`, plus Zallet `getwalletstatus`, `z_listaccounts` and `z_listtransactions`. Zallet marks `z_listtransactions` as experimental. Use a dedicated, low-volume account for the 10,000-row scan limit. Periodic checking selects up to 20 invoices per pass and includes invoices expired within the previous 24 hours. The checkout supports manual checks on older invoices. On-chain fees, signing and broadcasting belong to the payer wallet. [Zebra migration guide](https://zebra.zfnd.org/user/zcashd-api-migration-guide.html) · [Zallet RPC](https://zcash.github.io/zallet/rpc/index.html) · [ZIP-316](https://zips.z.cash/zip-0316) · [ZIP-321](https://zips.z.cash/zip-0321)

Automated tests exercise the reconciliation path with RPC fixtures. A live settlement requires funded external Testnet wallet access and a synchronized Zebra/Zallet deployment.

## Architecture and database

```text
Browser ── same-origin /api ── Next.js ── FastAPI ── PostgreSQL / SQLite
                                              └── read-only RPC ── Zebra + Zallet
Payer browser ── ZIP-321 ── external wallet ── Zcash Testnet
```

The [Alembic migration](backend/alembic/versions/0001_initial_schema.py) is the database schema. SQLAlchemy models group data as follows.

| Tables | Role |
|---|---|
| `users`, `sessions` | Argon2id credentials, roles and revocable JWT sessions |
| `invoices`, `invoice_receivers`, `payments` | Invoice ownership and mode, unique receiving destinations, immutable payment identifiers, confirmed amounts and reorg state |
| `demo_ledger` | Seeded balance activity, isolated from Testnet |
| `stores`, `products` | Multiple merchant catalogs, with invoice-backed orders |
| `disclosures`, `disclosure_access` | Selected encrypted report fields, expiry/revocation and timestamp-only access events |
| `api_keys`, `invoice_templates` | Hashed Demo API credentials and reusable invoice terms |

Balances and payment records use integer zatoshis. API amounts are strings and currency multiplication uses Decimal. The invoice service uses owner-scoped idempotency keys. ShieldPay serializes Demo credits per invoice and keys Testnet events by invoice, pool, transaction ID and output index. Authentication uses HttpOnly SameSite cookies, server-side logout and revocation, origin validation and an in-process rate limit. The checkout capability exposes the invoice title, recipient, amount, status and payment destination. Private descriptions and report snapshots use authenticated encryption. ShieldPay stores API secrets and disclosure tokens as digests. Protect the database and backups that hold financial query fields, invoice checkout capabilities and account metadata. For shared checkout links, deploy behind HTTPS, set `APP_ORIGIN` to the publicly reachable frontend origin and enable `SECURE_COOKIE=1`.

API endpoints use SQLAlchemy parameterized statements and send sanitized validation errors. Logging records route templates, request IDs and result codes. The local assistant runs deterministic rules against the current owner's records. It does not call any external model. A PDF receipt or shared report is an application artifact. The Zcash protocol provides the shielded transaction's on-chain privacy.

## API groups

| Area | Routes |
|---|---|
| Sessions | `POST /api/auth/{demo,register,login,logout}`, `GET /api/auth/me` |
| Overview / export | `GET /api/workspace?mode=demo&days=30`, `GET /api/export.csv` |
| Invoices | `POST /api/invoices`, `POST /api/invoices/batch`, `GET /api/invoices/{id}`, `GET /api/invoices/{id}/receipt` |
| Checkout | `GET /api/checkout/{token}`, `POST /api/checkout/{token}/{simulate,refresh}` |
| Wallet | `POST /api/wallet/payment-request`, `POST /api/wallet/demo-send` |
| Merchant | `GET/POST /api/stores`, `POST /api/stores/{id}/products` |
| Privacy | `GET/POST /api/disclosures`, `POST /api/disclosures/{id}/revoke`, `GET /api/disclosures/{id}/access`, `GET /api/reports/{token}` |
| Assistant / automation | `POST /api/assistant`, `GET/POST /api/templates`, `POST /api/templates/{id}/advance`, `DELETE /api/templates/{id}` |
| Developer | `GET/POST /api/keys`, `POST /api/keys/{id}/revoke`, `POST /api/sandbox/invoices` |

Developer Hub displays JavaScript and Python examples and a checkout embed. Sandbox requests require a Demo bearer key and an `Idempotency-Key` header.

## Tests

Run the backend tests from `shieldpay/backend`.

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

Build and test the frontend from `shieldpay/web`.

```powershell
npm.cmd run typecheck
npm.cmd run build
npx.cmd playwright install chromium
npm.cmd run test:e2e
```

Keep both services running when executing the Playwright test, which sends the public checkout to an independent browser context. Use `SHIELDPAY_E2E_URL` for a different origin or `SHIELDPAY_CHROMIUM` for an installed Chromium executable. Pass a workspace-local `--basetemp` to Pytest if the platform temp directory is restricted.

## Scope

| Area | Delivered |
|---|---|
| Dashboard | Cash-flow chart, period selection, balance estimates, histories and notifications while the workspace is open |
| Payments and invoices | Six invoice statuses, QR and checkout links, mail-client sharing, PDF, Demo transfers, Testnet wallet handoff and reconciliation |
| Merchant / automation | Stores, products, invoice-backed orders, CSV, batch Demo invoices, templates with in-app due dates |
| Privacy | Shielded/transparent guidance, field-level report sharing, expiry, revocation and access timestamps |
| Assistant | Local financial questions, simple categorization, reports, forecast from recent net flow, exception flags |
| Developer | OpenAPI, sandbox keys, per-key request counts, examples and checkout embed |

Remaining scope includes live FX, Testnet outgoing wallet history, automatic email delivery, webhooks and granular request logs, preflight wallet fees, local viewing-key verification, external AI, automated payouts, multi-recipient sends, payroll and an always-on scheduler for recurring invoices or out-of-app reminders. Merchant payment pages are per order. The Testnet setup is scoped to one configured wallet account and operator.

See the [three-minute jury script](DEMO.md).
