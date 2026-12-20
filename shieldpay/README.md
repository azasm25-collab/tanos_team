# ShieldPay

**Your money. Your privacy. Your control.**

ShieldPay helps a merchant issue a Zcash invoice, collect payment through a checkout or register, and share selected financial metrics. Demo Mode runs with local frontend and backend services. Testnet Mode uses the configured Zebra and Zallet infrastructure.

## Transparent Zcash Testnet wallet

Sign in as a registered workspace owner, switch to Testnet and open
`/app/wallet`. Create a dedicated test wallet or open a ShieldPay `.taz`
file. The file contains an **unencrypted private key**. Keep it out of
shared folders and backups accessible to others. Confirm the download
works by reopening it before receiving funds. Never import a mainnet key.

The wallet uses transparent `tm` addresses only. Anyone can see the address,
amounts and change. The browser signs v5 transactions for Testnet NU8.
FastAPI checks the network and forwards signed bytes to
`testnet.zec.rocks:443` over TLS using lightwalletd. Allow outbound gRPC
on the backend. The server receives the public address for balance checks.
No wallet key is sent to Supabase.

Refresh after a block to see confirmed outputs. A submitted TXID is not
proof of confirmation. Check its status before repeating a transfer.
The wallet selects up to 50 inputs, charges 5,000 zatoshis per input
with a minimum of 10,000 and adds change below 1,000 to the fee.
The wallet balance is independent of invoice analytics. Shielded invoice
monitoring and the `testnet_configured` flag still refer to Zebra and Zallet.

## Vercel Services

Import the repository root as one project. Leave build settings on automatic.
The root `vercel.json` sends `/api/supabase/me` to Next.js and all other
`/api/*` requests (including `/api/health`) directly to FastAPI. Next.js
serves the remaining paths. Browser requests use the same origin. There
are no server-to-server calls or service bindings on Vercel.

Configure the following in the project's environment settings before deploying.

- `DATABASE_URL` uses the Supabase session pooler, for example
  `postgresql+psycopg://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres?sslmode=require`.
  Percent-encode the password. The backend selects the existing `shieldpay` schema.
- `SHIELDPAY_SECRET` must match the secret that encrypted the database records.
  For the local launcher this defaults to the contents of `shieldpay/.data/supabase.secret`.
- Set `SECURE_COOKIE=1` and enable Vercel system environment variables.
  The backend uses the production project domain or the individual preview URL.
  Set `APP_ORIGIN` only to override that URL with an explicit origin.
  Use separate preview credentials, database and origin for preview deployments.
- Configure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWKS_URL`
  and a rotated `SUPABASE_SECRET_KEY` for the Next.js auth endpoint.

Run migrations separately before deployment with `python run_supabase.py --migrate-only`
from the backend directory for the existing Supabase project. The deployed
entrypoint does not run migrations. Leave `ZCASH_POLL_SECONDS=0` on Vercel.
Continuous polling requires a separate worker.

From the repository root run `npx vercel dev --local` with development variables
in the shell, a development database and the local origin. Check `/api/health`
for database connectivity, `/api/docs` for FastAPI, and `/api/supabase/me`
for a 401 without a token. The standalone Next.js proxy uses `API_INTERNAL_URL`
only outside Vercel.

## Local API with Supabase

From the repository root run `shieldpay\backend\.venv\Scripts\python.exe shieldpay\backend\run_supabase.py` in the PyCharm terminal after installing backend dependencies. Set `SUPABASE_DB_PASSWORD` in `shieldpay/backend/.env` or the process environment, or enter it at the prompt. The launcher uses the Supabase session pooler on port 5432 over TLS.

The launcher creates the private `shieldpay` schema, applies migrations and starts the API. Keep this schema out of Supabase's exposed schemas. Preserve `shieldpay/.data/supabase.secret` securely across launches or supply the same `SHIELDPAY_SECRET` on every machine. Start the frontend separately as described below. SQLite data stays local.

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

Run `alembic upgrade head` against the existing database before deploying upgraded application code. Keep the existing secret and database URL. The new migrations add tables and optional or defaulted columns.

## Marketplace rates, webhooks and assistant

- The wallet can display live [CoinGecko ZEC prices](https://docs.coingecko.com/reference/simple-price) and a [Frankfurter USD/KZT reference rate](https://frankfurter.dev/currencies/). `COINGECKO_API_KEY` accepts a CoinGecko Demo API key if required by the provider. Market quotes have a five-minute validity for creating the invoice. The finalized ZEC amount remains fixed for the invoice lifetime, and conversion rounds up to the nearest zatoshi. Testnet fiat quotes require current rate data. Demo quotes use fixed illustrative rates.
- `SHIELDPAY_WEBHOOK_ALLOWLIST` enables delivery to exact, operator-approved HTTPS URLs. Register a destination in Developer Hub from a member account and save the one-time signing secret. Verify `ShieldPay-Signature` as `v1=` followed by the hex HMAC-SHA256 of `timestamp + "." + raw_body`. Use `ShieldPay-Timestamp` to reject old requests and `ShieldPay-Event` to deduplicate deliveries. Each retry gets a new timestamp and the same event ID. The API shows attempts and the last HTTP status. Destination ownership, public DNS and egress policy belong to the deployment operator.
- Set `OPENAI_API_KEY` and `SHIELDPAY_OPENAI_MODEL` to enable OpenAI explanations for members. The assistant asks for consent on each request and sends the last 30 days of aggregate ZEC totals and the workspace mode, with `store: false`. Local analysis and invoice drafts work without these settings. [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- To enable password recovery, supply `SHIELDPAY_SMTP_HOST`, `SHIELDPAY_SMTP_FROM` and the SMTP credentials if required. The SMTP port defaults to 465 and uses implicit TLS. Reset links use the configured `APP_ORIGIN`, expire after 30 minutes and are single-use. A password reset ends existing sessions and preserves the configured second factor. [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)

The earlier Node/Firebase prototype and its launch instructions remain in [LEGACY.md](LEGACY.md). Its storage is independent of the new application.

## Teams and organizations

Every existing account keeps its records and becomes the Owner of its own workspace. Settings lets registered users create an invitation, accept an invitation issued to their email address, and switch workspaces. Send the single-use code directly to the intended recipient. It expires in 24 hours. An Owner or Admin can revoke outstanding invitations and remove memberships within their authority.

| Workspace role | Access |
|---|---|
| Owner | All workspace operations, administrator invitations and role changes, report publication, API keys, webhooks and wallet actions |
| Admin | Invoices, POS, Store, schedules, analytics, exports and local assistant. Can manage Cashiers and Accountants |
| Cashier | POS invoices, POS-only payment activity, POS receipts and related notifications |
| Accountant | Read-only invoices, analytics, exports and local assistant |

Account security and notification preferences apply to the signed-in account. Member removal takes effect on subsequent requests. The owner remains fixed for the workspace, so role changes require no transfer of existing records. Public checkout and report URLs retain their capability-based access.

## Payment notifications

Open **Settings → Notification channels** in a registered account. New paid, underpaid, overpaid and expiring invoices can trigger delivery. The worker checks every 30 seconds and saves channel delivery attempts. Invoice expiry reminders are recorded when an unpaid invoice is within one hour of expiry. Automation templates support an optional reminder when a manual invoice is due, separate from automatic Demo invoices. The bell shows historical notices and supports reading individual notices or a page at a time.

- **Email.** Configure the SMTP settings above and enable payment emails in Settings. Select an optional daily UTC hour for a plain-text report covering the previous UTC day. Payment emails contain a status and mode with a link to ShieldPay. Reports include the receipt count and aggregate ZEC. Demo and Testnet are labeled separately. The email address is the registered account address.
- **Telegram.** Set `SHIELDPAY_TELEGRAM_BOT_TOKEN` and `SHIELDPAY_TELEGRAM_CHATS`, a JSON mapping of lowercase registered email addresses to approved chat IDs. Have the recipient open a chat with the bot and start it before enabling the channel. Use a private chat for account notifications. [Telegram Bot API](https://core.telegram.org/bots/api#sendmessage)
- **Browser Push.** Set `SHIELDPAY_VAPID_PRIVATE_KEY` to an unpadded base64url P-256 private scalar and `SHIELDPAY_VAPID_SUBJECT` to a contact such as `mailto:ops@example.com`. Use HTTPS outside localhost. In Settings, enable notifications on the current browser and grant permission. The API derives the public key, encrypts subscription details at rest and accepts only supported push service hosts. A user can revoke any of their browser subscriptions in Settings. Rotating the VAPID key requires renewing subscriptions. [PushManager](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe)

To generate a VAPID private scalar locally, run this command from the backend directory and store the output directly as a secret.

```powershell
.\.venv\Scripts\python.exe -c "from cryptography.hazmat.primitives.asymmetric import ec; from base64 import urlsafe_b64encode; n=ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value; print(urlsafe_b64encode(n.to_bytes(32,'big')).decode().rstrip('='))"
```

External channels are opt-in and follow the account's own workspace. Payment alerts omit invoice names, amounts, addresses and checkout tokens. Daily email reports deliberately include totals. The delivery history records provider acceptance or failure. Delivery can be retried after interrupted or failed attempts, and a provider may accept a message more than once if its response is lost. Unconfigured channels show setup instructions.
## Try the payment flow

1. Launch Demo Mode and open **New invoice**. Use a reference, an amount such as `2.5` and a displayed recipient.
2. Open or copy the checkout link. A second browser or incognito tab can use it without an account. The Demo QR opens the checkout. A Testnet QR encodes the wallet payment request.
3. Select **Simulate payment**. Confirming appears immediately. Select **Confirm demo payment**. Choose a partial or excess amount to see Underpaid or Overpaid. A partial payment can be topped up.
4. The organizer sees the updated status and the transaction on refresh or during the dashboard’s polling cycle. Download the PDF from the settled invoice row.
5. In **Privacy center**, choose one or more metrics, create a report link, open it in the second browser, then inspect the access log and revoke the link.

A newly launched Demo session includes several months of activity, sample stores and categories, an invoice schedule, and pending, paid and expired invoices. Each 12-hour Demo session has its own data. Registered accounts start empty. The Testnet dashboard totals confirmed invoice receipts. The external wallet shows the spendable balance.

## Testnet configuration and verification

1. Run a [Zebra release](https://github.com/ZcashFoundation/zebra/releases) and a [Zallet release](https://github.com/zcash/zallet/releases) compatible with the active public Testnet upgrade. Follow [the Zebra integration guide](https://zebra.zfnd.org/user/zallet.html) and [Zallet wallet setup](https://zcash.github.io/zallet/guide/setup.html). Keep both RPC services on a private interface or network. Zebra's Testnet genesis and the matching synchronized wallet tip are verified by the adapter.
2. In a dedicated Zallet wallet import a Sapling extended full viewing key using the documented `z_importviewingkey` method, or provision a watch-only account and receiving addresses supported by that Zallet release. Use `z_listaccounts` to find its UUID and tracked addresses. Keep the spending wallet separate. ShieldPay accepts standalone Sapling addresses and Unified Addresses with shielded-only receivers when the configured account tracks them. The documented Sapling viewing-key import path is available for testing. Viewing keys are provisioned directly in Zallet.
3. Set `ZEBRA_RPC_URL`, `ZCASH_RPC_URL`, `ZCASH_RPC_USER`, `ZCASH_RPC_PASSWORD` and `ZALLET_ACCOUNT_UUID`. Set `SHIELDPAY_TESTNET_EMAIL` to the registered operator account. Set `ZCASH_POLL_SECONDS=30` for periodic reconciliation or leave it at `0` for on-demand checks. The default settlement threshold is two confirmations.
4. Sign in as the operator, switch to **Testnet Mode**, and enter a fresh receiving address that the watch-only account tracks. Open the generated ZIP-321 URI in a compatible Testnet wallet and review the fee there. Transfer test ZEC only after approving the payment in that wallet. If the wallet does not register the URI scheme, scan the QR or use its import-payment-request option.
5. Use **Check Testnet status** on the checkout or **Check wallet** on the invoice. Settlement uses outputs in the configured receiving account and verifies the recipient, output index and integer zatoshis. A scan is applied only after a complete result. Subsequent scans can reverse the recorded state after a chain reorganization.

The adapter uses Zebra `getblockchaininfo`, `getblockhash`, `z_validateaddress` and `z_listunifiedreceivers`, plus Zallet `getwalletstatus`, `z_listaccounts` and `z_listtransactions`. Zallet marks `z_listtransactions` as experimental. Use a dedicated, low-volume account for the 10,000-row scan limit. Periodic checking selects up to 20 invoices per pass and includes invoices expired within the previous 24 hours. The checkout supports manual checks on older invoices. On-chain fees, signing and broadcasting belong to the payer wallet. [Zebra migration guide](https://zebra.zfnd.org/user/zcashd-api-migration-guide.html) · [Zallet RPC](https://zcash.github.io/zallet/rpc/index.html) · [ZIP-316](https://zips.z.cash/zip-0316) · [ZIP-321](https://zips.z.cash/zip-0321)

To publish a Testnet Store, set `SHIELDPAY_TESTNET_STORE_ADDRESSES` to a comma-separated list of up to 100 fresh shielded-only Testnet addresses tracked by the configured watch-only account. Select **Zcash Testnet** in the Store publication form. ShieldPay verifies the address and payment history before reserving its receivers atomically with the order. Replenish the pool with fresh addresses generated outside ShieldPay. Checkout returns an error if it cannot verify and reserve an address. Demo stores use simulated checkout.

Automated tests exercise the reconciliation path with RPC fixtures. A live settlement requires funded external Testnet wallet access and a synchronized Zebra/Zallet deployment.

## Architecture and database

```text
Browser ── same-origin /api ── Next.js ── FastAPI ── PostgreSQL / SQLite
                                              └── read-only RPC ── Zebra + Zallet
Payer browser ── ZIP-321 ── external wallet ── Zcash Testnet
```

The [Alembic migrations](backend/alembic/versions) version the database schema. SQLAlchemy models group data as follows.

| Tables | Role |
|---|---|
| `users`, `sessions` | Argon2id credentials, roles and revocable JWT sessions |
| `invoices`, `invoice_receivers`, `payments` | Invoice ownership and mode, unique receiving destinations, immutable payment identifiers, confirmed amounts and reorg state |
| `demo_ledger` | Seeded balance activity, isolated from Testnet |
| `stores`, `products` | Multiple merchant catalogs, with invoice-backed orders |
| `disclosures`, `disclosure_access` | Selected encrypted report fields, expiry/revocation and timestamp-only access events |
| `api_keys`, `invoice_templates` | Hashed Demo API credentials and reusable invoice terms |
| `invoice_events`, `notification_reads`, `login_events` | Status and sign-in history, persistent read state |
| `store_order_lines`, `store_promotions`, `schedule_runs` | Cart reservations, discounts and recurring Demo invoice history |
| `webhook_endpoints`, `webhook_deliveries` | Encrypted signing secrets and retry outbox |

Balances and payment records use integer zatoshis. API amounts are strings and currency multiplication uses Decimal. The invoice service uses owner-scoped idempotency keys. ShieldPay serializes Demo credits per invoice and keys Testnet events by invoice, pool, transaction ID and output index. Authentication uses HttpOnly SameSite cookies, server-side logout and revocation, origin validation and an in-process rate limit. The checkout capability exposes the invoice title, recipient, amount, status and payment destination. Private descriptions and report snapshots use authenticated encryption. ShieldPay stores API secrets and disclosure tokens as digests. Protect the database and backups that hold financial query fields, invoice checkout capabilities and account metadata. For shared checkout links, deploy behind HTTPS, set `APP_ORIGIN` to the publicly reachable frontend origin and enable `SECURE_COOKIE=1`.

API endpoints use SQLAlchemy parameterized statements and return sanitized validation errors. Logging records route templates, request IDs and result codes. The local assistant runs deterministic rules against the current owner's records. A PDF receipt or shared report is an application artifact. The Zcash protocol provides shielded outputs' on-chain privacy.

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

Additional routes include `GET /api/checkout/{token}/events`, `GET /api/invoices/{id}/history`, `POST /api/invoices/{id}/cancel`, `GET /api/privacy/score`, `POST /api/disclosures/preview`, `GET /api/rates`, `POST /api/rates/quote`, `GET /api/storefront/{id}`, `POST /api/storefront/{id}/orders`, `POST /api/pos/invoices` and `GET /api/notifications`. Developer Hub includes PHP examples, an interactive Demo API sandbox, and an HTML checkout-button generator.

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
| Dashboard | 24-hour to annual and custom UTC periods, comparisons, calendar deadlines, reports in PDF/CSV/XLSX, widget preferences |
| Payments and invoices | ZEC and fiat quotes, checkout SSE, countdown, partial and excess payments, cancellation, status history, PDF receipts, Testnet reconciliation |
| Privacy | Privacy Score for report links, disclosure scope, sessions and TOTP, preview, single-use and view-limited sharing, access log and revocation |
| Store and POS | Public Demo catalogs, cart, images, stock reservations and discounts, touch keypad, QR checkout, receipt and shift summary |
| Operations and security | In-app notifications, automatic Demo schedules and run history, encrypted TOTP, hashed recovery codes, session revocation and optional SMTP password recovery |
| Assistant and Developer | Local analyses and drafts, opt-in aggregate explanations, OpenAPI, Demo keys, interactive sandbox and signed webhooks |
| PWA and languages | Installable production shell with network-only payment data, English, Russian and Kazakh interface, persisted browser-language selection and localized API errors |

Automatic schedules create Demo invoices. Testnet POS requires a fresh shielded address. A public Store can allocate a verified address from the configured Testnet operator's watch-only pool. See the [requirements audit](REQUIREMENTS-AUDIT.md) for code, test evidence and coverage gaps.

See the [three-minute jury script](DEMO.md).
