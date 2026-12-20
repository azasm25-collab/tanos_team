-- Fresh project only. Run once in Supabase SQL Editor.
BEGIN;
CREATE SCHEMA shieldpay;
REVOKE ALL ON SCHEMA shieldpay FROM PUBLIC, anon, authenticated;
SET LOCAL search_path = shieldpay;


CREATE TABLE alembic_version (
    version_num VARCHAR(32) NOT NULL, 
    CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num)
);

-- Running upgrade  -> 0001

CREATE TABLE users (
    id VARCHAR(32) NOT NULL, 
    email VARCHAR(254), 
    password_hash TEXT, 
    role VARCHAR(12) NOT NULL, 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (email)
);

CREATE TABLE api_keys (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    name VARCHAR(100) NOT NULL, 
    digest VARCHAR(64) NOT NULL, 
    created BIGINT NOT NULL, 
    uses INTEGER NOT NULL, 
    revoked BOOLEAN NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    UNIQUE (digest)
);

CREATE INDEX ix_api_keys_owner ON api_keys (owner);

CREATE TABLE demo_ledger (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    title VARCHAR(120) NOT NULL, 
    category VARCHAR(40) NOT NULL, 
    amount BIGINT NOT NULL, 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_demo_ledger_owner ON demo_ledger (owner);

CREATE TABLE disclosures (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    token_hash VARCHAR(64) NOT NULL, 
    snapshot TEXT NOT NULL, 
    expires BIGINT NOT NULL, 
    revoked BOOLEAN NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    UNIQUE (token_hash)
);

CREATE INDEX ix_disclosures_owner ON disclosures (owner);

CREATE TABLE invoice_templates (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    name VARCHAR(120) NOT NULL, 
    amount BIGINT NOT NULL, 
    interval INTEGER NOT NULL, 
    next_due BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_invoice_templates_owner ON invoice_templates (owner);

CREATE TABLE sessions (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    expires BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_sessions_owner ON sessions (owner);

CREATE TABLE stores (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    name VARCHAR(100) NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_stores_owner ON stores (owner);

CREATE TABLE disclosure_access (
    id VARCHAR(32) NOT NULL, 
    disclosure_id VARCHAR(32) NOT NULL, 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(disclosure_id) REFERENCES disclosures (id) ON DELETE CASCADE
);

CREATE INDEX ix_disclosure_access_disclosure_id ON disclosure_access (disclosure_id);

CREATE TABLE invoices (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    public_id VARCHAR(64) NOT NULL, 
    request_key VARCHAR(64), 
    request_hash VARCHAR(64), 
    mode VARCHAR(8) NOT NULL, 
    title VARCHAR(120) NOT NULL, 
    recipient VARCHAR(120) NOT NULL, 
    description TEXT NOT NULL, 
    last_scan BIGINT DEFAULT '0' NOT NULL, 
    amount BIGINT NOT NULL, 
    created BIGINT NOT NULL, 
    expires BIGINT NOT NULL, 
    address VARCHAR(512), 
    store_id VARCHAR(32), 
    PRIMARY KEY (id), 
    CONSTRAINT ck_invoice_amount CHECK (amount > 0), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    FOREIGN KEY(store_id) REFERENCES stores (id), 
    UNIQUE (address), 
    UNIQUE (owner, request_key), 
    UNIQUE (public_id)
);

CREATE INDEX ix_invoice_owner_mode_created ON invoices (owner, mode, created);

CREATE TABLE products (
    id VARCHAR(32) NOT NULL, 
    store_id VARCHAR(32) NOT NULL, 
    name VARCHAR(100) NOT NULL, 
    amount BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE INDEX ix_products_store_id ON products (store_id);

CREATE TABLE invoice_receivers (
    address VARCHAR(512) NOT NULL, 
    invoice_id VARCHAR(32) NOT NULL, 
    PRIMARY KEY (address), 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE
);

CREATE INDEX ix_invoice_receivers_invoice_id ON invoice_receivers (invoice_id);

CREATE TABLE payments (
    id VARCHAR(32) NOT NULL, 
    invoice_id VARCHAR(32) NOT NULL, 
    event_key VARCHAR(160) NOT NULL, 
    amount BIGINT NOT NULL, 
    confirmations INTEGER NOT NULL, 
    active BOOLEAN NOT NULL, 
    txid VARCHAR(64), 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT ck_payment_amount CHECK (amount > 0), 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE, 
    UNIQUE (invoice_id, event_key)
);

CREATE INDEX ix_payments_invoice_id ON payments (invoice_id);

INSERT INTO alembic_version (version_num) VALUES ('0001') RETURNING alembic_version.version_num;

-- Running upgrade 0001 -> 0002

ALTER TABLE disclosures ADD COLUMN max_views INTEGER;

UPDATE alembic_version SET version_num='0002' WHERE alembic_version.version_num = '0001';

-- Running upgrade 0002 -> 0003

ALTER TABLE invoices ADD COLUMN fiat_quote TEXT;

ALTER TABLE invoices ADD COLUMN cancelled BOOLEAN DEFAULT false NOT NULL;

UPDATE alembic_version SET version_num='0003' WHERE alembic_version.version_num = '0002';

-- Running upgrade 0003 -> 0004

ALTER TABLE stores ADD COLUMN published BOOLEAN DEFAULT false NOT NULL;

ALTER TABLE stores ADD COLUMN description VARCHAR(500) DEFAULT '' NOT NULL;

ALTER TABLE products ADD COLUMN category VARCHAR(100) DEFAULT '' NOT NULL;

ALTER TABLE invoices ADD COLUMN order_items TEXT;

ALTER TABLE invoices ADD COLUMN pos BOOLEAN DEFAULT false NOT NULL;

CREATE INDEX ix_invoice_store_id ON invoices (store_id);

UPDATE alembic_version SET version_num='0004' WHERE alembic_version.version_num = '0003';

-- Running upgrade 0004 -> 0005

ALTER TABLE invoice_templates ADD COLUMN automatic BOOLEAN DEFAULT false NOT NULL;

CREATE INDEX ix_templates_schedule ON invoice_templates (automatic, next_due);

CREATE TABLE schedule_runs (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    invoice_id VARCHAR(32) NOT NULL, 
    name VARCHAR(100) NOT NULL, 
    planned BIGINT NOT NULL, 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE
);

CREATE INDEX ix_schedule_runs_owner ON schedule_runs (owner, created);

UPDATE alembic_version SET version_num='0005' WHERE alembic_version.version_num = '0004';

-- Running upgrade 0005 -> 0006

ALTER TABLE users ADD COLUMN totp_secret TEXT;

ALTER TABLE users ADD COLUMN totp_last_step BIGINT;

ALTER TABLE users ADD COLUMN recovery_hashes TEXT;

CREATE TABLE login_events (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_login_events_owner_created ON login_events (owner, created);

UPDATE alembic_version SET version_num='0006' WHERE alembic_version.version_num = '0005';

-- Running upgrade 0006 -> 0007

CREATE TABLE invoice_events (
    id VARCHAR(32) NOT NULL, 
    invoice_id VARCHAR(32) NOT NULL, 
    status VARCHAR(16) NOT NULL, 
    created BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE
);

CREATE INDEX ix_invoice_events_invoice_created ON invoice_events (invoice_id, created);

CREATE TABLE notification_reads (
    owner VARCHAR(32) NOT NULL, 
    event_id VARCHAR(64) NOT NULL, 
    PRIMARY KEY (owner, event_id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

UPDATE alembic_version SET version_num='0007' WHERE alembic_version.version_num = '0006';

-- Running upgrade 0007 -> 0008

ALTER TABLE stores ADD COLUMN logo TEXT;

ALTER TABLE products ADD COLUMN image TEXT;

ALTER TABLE products ADD COLUMN stock INTEGER;

CREATE TABLE store_promotions (
    store_id VARCHAR(32) NOT NULL, 
    code VARCHAR(32) NOT NULL, 
    percent INTEGER NOT NULL, 
    active BOOLEAN NOT NULL, 
    PRIMARY KEY (store_id, code), 
    FOREIGN KEY(store_id) REFERENCES stores (id) ON DELETE CASCADE
);

CREATE TABLE store_order_lines (
    invoice_id VARCHAR(32) NOT NULL, 
    product_id VARCHAR(32) NOT NULL, 
    quantity INTEGER NOT NULL, 
    PRIMARY KEY (invoice_id, product_id), 
    FOREIGN KEY(invoice_id) REFERENCES invoices (id) ON DELETE CASCADE, 
    FOREIGN KEY(product_id) REFERENCES products (id) ON DELETE CASCADE
);

CREATE INDEX ix_store_order_lines_product_id ON store_order_lines (product_id);

UPDATE alembic_version SET version_num='0008' WHERE alembic_version.version_num = '0007';

-- Running upgrade 0008 -> 0009

CREATE TABLE webhook_endpoints (
    id VARCHAR(32) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    url VARCHAR(500) NOT NULL, 
    secret TEXT NOT NULL, 
    enabled BOOLEAN NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (owner, url), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE webhook_deliveries (
    id VARCHAR(32) NOT NULL, 
    endpoint_id VARCHAR(32) NOT NULL, 
    event_id VARCHAR(32) NOT NULL, 
    payload TEXT NOT NULL, 
    next_attempt BIGINT NOT NULL, 
    attempts INTEGER NOT NULL, 
    delivered BOOLEAN NOT NULL, 
    last_status INTEGER, 
    PRIMARY KEY (id), 
    UNIQUE (endpoint_id, event_id), 
    FOREIGN KEY(endpoint_id) REFERENCES webhook_endpoints (id) ON DELETE CASCADE, 
    FOREIGN KEY(event_id) REFERENCES invoice_events (id) ON DELETE CASCADE
);

CREATE INDEX ix_webhook_due ON webhook_deliveries (delivered, next_attempt);

UPDATE alembic_version SET version_num='0009' WHERE alembic_version.version_num = '0008';

-- Running upgrade 0009 -> 0010

CREATE TABLE password_resets (
    owner VARCHAR(32) NOT NULL, 
    token_hash VARCHAR(64) NOT NULL, 
    expires BIGINT NOT NULL, 
    requested BIGINT NOT NULL, 
    PRIMARY KEY (owner), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    UNIQUE (token_hash)
);

UPDATE alembic_version SET version_num='0010' WHERE alembic_version.version_num = '0009';

-- Running upgrade 0010 -> 0011

CREATE TABLE team_members (
    owner VARCHAR(32) NOT NULL, 
    user_id VARCHAR(32) NOT NULL, 
    role VARCHAR(12) NOT NULL, 
    PRIMARY KEY (owner, user_id), 
    CHECK (owner != user_id), 
    CHECK (role IN ('admin','cashier','accountant')), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_team_members_user_id ON team_members (user_id);

CREATE TABLE team_invites (
    owner VARCHAR(32) NOT NULL, 
    email VARCHAR(254) NOT NULL, 
    role VARCHAR(12) NOT NULL, 
    token_hash VARCHAR(64) NOT NULL, 
    expires BIGINT NOT NULL, 
    PRIMARY KEY (owner, email), 
    CHECK (role IN ('admin','cashier','accountant')), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE, 
    UNIQUE (token_hash)
);

UPDATE alembic_version SET version_num='0011' WHERE alembic_version.version_num = '0010';

-- Running upgrade 0011 -> 0012

CREATE TABLE notification_preferences (
    owner VARCHAR(32) NOT NULL, 
    email BOOLEAN NOT NULL, 
    telegram BOOLEAN NOT NULL, 
    report_hour INTEGER, 
    locale VARCHAR(2) NOT NULL, 
    since BIGINT NOT NULL, 
    PRIMARY KEY (owner), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE push_subscriptions (
    id VARCHAR(64) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    config TEXT NOT NULL, 
    since BIGINT NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_push_subscriptions_owner ON push_subscriptions (owner);

CREATE TABLE notification_deliveries (
    id VARCHAR(64) NOT NULL, 
    owner VARCHAR(32) NOT NULL, 
    channel VARCHAR(10) NOT NULL, 
    kind VARCHAR(16) NOT NULL, 
    mode VARCHAR(7), 
    created BIGINT NOT NULL, 
    attempts INTEGER NOT NULL, 
    next_attempt BIGINT NOT NULL, 
    delivered BOOLEAN NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(owner) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_notification_delivery_owner_created ON notification_deliveries (owner, created);

UPDATE alembic_version SET version_num='0012' WHERE alembic_version.version_num = '0011';

-- Running upgrade 0012 -> 0013

ALTER TABLE invoice_templates ADD COLUMN remind BOOLEAN DEFAULT false NOT NULL;

UPDATE alembic_version SET version_num='0013' WHERE alembic_version.version_num = '0012';

-- Running upgrade 0013 -> 0014

ALTER TABLE stores ADD COLUMN checkout_mode VARCHAR(7) DEFAULT 'demo' NOT NULL;

UPDATE alembic_version SET version_num='0014' WHERE alembic_version.version_num = '0013';

COMMIT;

