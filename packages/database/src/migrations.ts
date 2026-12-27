export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: "initial_gastronomy_schema",
    sql: String.raw`
CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS permissions (
  code TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id),
  permission_code TEXT NOT NULL REFERENCES permissions(code),
  PRIMARY KEY (role_id, permission_code)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  pin_hash TEXT NOT NULL,
  must_change_pin INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cash_sessions (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  business_date TEXT NOT NULL,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opened_by_user_id TEXT NOT NULL REFERENCES users(id),
  closed_by_user_id TEXT REFERENCES users(id),
  opening_amount_minor INTEGER NOT NULL CHECK (opening_amount_minor >= 0),
  expected_amount_minor INTEGER,
  counted_amount_minor INTEGER,
  difference_minor INTEGER,
  status TEXT NOT NULL CHECK (status IN ('OPEN','CLOSED')),
  note TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS cash_sessions_one_open_per_number
  ON cash_sessions(number) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS cash_sessions_business_date_idx ON cash_sessions(business_date);

CREATE TABLE IF NOT EXISTS payment_methods (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  affects_cash INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  type TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  affects_cash INTEGER NOT NULL DEFAULT 1,
  payment_method_id TEXT REFERENCES payment_methods(id),
  order_id TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cash_movements_session_idx ON cash_movements(cash_session_id, created_at);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  name TEXT NOT NULL,
  code TEXT UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  stock_minor INTEGER,
  print_destination TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS products_category_idx ON products(category_id, active, sort_order);
CREATE INDEX IF NOT EXISTS products_name_idx ON products(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS price_lists (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS product_prices (
  product_id TEXT NOT NULL REFERENCES products(id),
  price_list_id TEXT NOT NULL REFERENCES price_lists(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (product_id, price_list_id)
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  phone_normalized TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS customers_phone_idx ON customers(phone_normalized);
CREATE INDEX IF NOT EXISTS customers_name_idx ON customers(name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  address TEXT NOT NULL,
  notes TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  name TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('DINE_IN','TAKEAWAY','DELIVERY')),
  operational_status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  cash_session_created_id TEXT NOT NULL REFERENCES cash_sessions(id),
  cash_session_paid_id TEXT REFERENCES cash_sessions(id),
  table_id TEXT REFERENCES restaurant_tables(id),
  customer_id TEXT REFERENCES customers(id),
  customer_name_snapshot TEXT,
  customer_phone_snapshot TEXT,
  delivery_address_snapshot TEXT,
  delivery_fee_minor INTEGER NOT NULL DEFAULT 0,
  promised_at TEXT,
  scheduled INTEGER NOT NULL DEFAULT 0,
  waiter_user_id TEXT REFERENCES users(id),
  driver_user_id TEXT REFERENCES users(id),
  notes TEXT,
  subtotal_minor INTEGER NOT NULL DEFAULT 0,
  discount_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0,
  paid_minor INTEGER NOT NULL DEFAULT 0,
  printed_at TEXT,
  print_count INTEGER NOT NULL DEFAULT 0,
  cancelled_at TEXT,
  cancellation_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_one_active_per_table
  ON orders(table_id) WHERE table_id IS NOT NULL AND operational_status NOT IN ('DELIVERED','CANCELLED');
CREATE INDEX IF NOT EXISTS orders_number_idx ON orders(number);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders(operational_status, payment_status);
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders(created_at);
CREATE INDEX IF NOT EXISTS orders_promised_idx ON orders(promised_at);
CREATE INDEX IF NOT EXISTS orders_cash_created_idx ON orders(cash_session_created_id);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  product_name_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_minor_snapshot INTEGER NOT NULL,
  price_list_id TEXT REFERENCES price_lists(id),
  discount_minor_snapshot INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items(order_id, sort_order);

CREATE TABLE IF NOT EXISTS order_item_halves (
  id TEXT PRIMARY KEY,
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  position TEXT NOT NULL CHECK (position IN ('FIRST','SECOND')),
  product_name_snapshot TEXT NOT NULL,
  price_minor_snapshot INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_item_modifiers (
  id TEXT PRIMARY KEY,
  order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
  modifier_id TEXT,
  name_snapshot TEXT NOT NULL,
  unit_price_minor_snapshot INTEGER NOT NULL,
  scope TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  payment_method_id TEXT NOT NULL REFERENCES payment_methods(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  received_minor INTEGER,
  reference TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_order_idx ON payments(order_id);
CREATE INDEX IF NOT EXISTS payments_cash_idx ON payments(cash_session_id, created_at);

CREATE TABLE IF NOT EXISTS print_jobs (
  id TEXT PRIMARY KEY,
  order_id TEXT REFERENCES orders(id),
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  printer_name TEXT,
  copies INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  printed_at TEXT
);
CREATE INDEX IF NOT EXISTS print_jobs_order_idx ON print_jobs(order_id, created_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  business_date TEXT,
  operator_user_id TEXT REFERENCES users(id),
  authorizer_user_id TEXT REFERENCES users(id),
  permission_used TEXT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  metadata_json TEXT
);
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log(entity_type, entity_id, timestamp);
CREATE INDEX IF NOT EXISTS audit_log_business_date_idx ON audit_log(business_date, timestamp);

CREATE TABLE IF NOT EXISTS domain_events (
  id TEXT PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  published_at TEXT
);
CREATE INDEX IF NOT EXISTS domain_events_pending_idx ON domain_events(published_at, occurred_at);
`,
  },
  {
    version: 2,
    name: "modifiers_stock_and_delivery_ledger",
    sql: String.raw`
CREATE TABLE IF NOT EXISTS modifier_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  min_select INTEGER NOT NULL DEFAULT 0,
  max_select INTEGER NOT NULL DEFAULT 99,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS modifiers (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES modifier_groups(id),
  name TEXT NOT NULL,
  price_minor INTEGER NOT NULL DEFAULT 0 CHECK (price_minor >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(group_id, name)
);

CREATE TABLE IF NOT EXISTS product_modifiers (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  modifier_id TEXT NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE,
  PRIMARY KEY(product_id, modifier_id)
);

CREATE TABLE IF NOT EXISTS delivery_ledger (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  driver_user_id TEXT NOT NULL REFERENCES users(id),
  restaurant_amount_minor INTEGER NOT NULL,
  delivery_fee_minor INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('DRIVER_OWES_BUSINESS','BUSINESS_OWES_DRIVER')),
  amount_due_minor INTEGER NOT NULL,
  settled_amount_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SETTLED')),
  created_at TEXT NOT NULL,
  settled_at TEXT,
  settled_by_user_id TEXT REFERENCES users(id),
  settlement_reason TEXT
);
CREATE INDEX IF NOT EXISTS delivery_ledger_driver_idx ON delivery_ledger(driver_user_id, status, created_at);
`,
  },
  {
    version: 3,
    name: "historical_category_snapshot",
    sql: String.raw`
ALTER TABLE order_items ADD COLUMN category_name_snapshot TEXT;
UPDATE order_items
SET category_name_snapshot = (
  SELECT c.name FROM products p JOIN categories c ON c.id = p.category_id
  WHERE p.id = order_items.product_id
)
WHERE category_name_snapshot IS NULL;
`,
  },
  {
    version: 4,
    name: "staff_number_for_keyboard_entry",
    sql: String.raw`
ALTER TABLE users ADD COLUMN staff_number INTEGER;
UPDATE users SET staff_number = rowid WHERE staff_number IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_staff_number_idx ON users(staff_number);
`,
  },
  {
    version: 5,
    name: "order_drafts_and_driver_collection",
    sql: String.raw`
ALTER TABLE orders ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'CONFIRMED'
  CHECK (lifecycle_status IN ('DRAFT','CONFIRMED'));
ALTER TABLE orders ADD COLUMN confirmed_at TEXT;
ALTER TABLE orders ADD COLUMN collected_by_driver INTEGER NOT NULL DEFAULT 0;
UPDATE orders SET confirmed_at = created_at WHERE lifecycle_status = 'CONFIRMED';
CREATE INDEX IF NOT EXISTS orders_lifecycle_idx ON orders(lifecycle_status, operational_status);
`,
  },
  {
    version: 6,
    name: "auditable_payment_refunds",
    sql: String.raw`
CREATE TABLE IF NOT EXISTS payment_refunds (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id),
  order_id TEXT NOT NULL REFERENCES orders(id),
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reason TEXT NOT NULL,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  authorized_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payment_refunds_payment_idx ON payment_refunds(payment_id, created_at);
CREATE INDEX IF NOT EXISTS payment_refunds_order_idx ON payment_refunds(order_id, created_at);
CREATE INDEX IF NOT EXISTS payment_refunds_cash_idx ON payment_refunds(cash_session_id, created_at);
`,
  },
  {
    version: 7,
    name: "unify_takeaway_and_delivery_prices",
    sql: String.raw`
-- Direct upgrades from before v7 must not overwrite an explicit delivery price
-- before the price-books conversion can read it. Applied migrations never rerun.
INSERT OR IGNORE INTO product_prices(product_id, price_list_id, amount_minor, updated_at)
SELECT pp.product_id, delivery.id, pp.amount_minor, pp.updated_at
FROM product_prices pp
JOIN price_lists takeaway ON takeaway.id=pp.price_list_id AND takeaway.code='TAKEAWAY'
JOIN price_lists delivery ON delivery.code='DELIVERY';
`,
  },
  {
    version: 8,
    name: "cash_closing_float_reconciliation",
    sql: String.raw`
ALTER TABLE cash_sessions ADD COLUMN closing_float_amount_minor INTEGER;
ALTER TABLE cash_sessions ADD COLUMN cash_removed_amount_minor INTEGER;
ALTER TABLE cash_sessions ADD COLUMN float_difference_minor INTEGER;
`,
  },
  {
    version: 9,
    name: "delivery_fee_per_customer_address",
    sql: String.raw`
ALTER TABLE customer_addresses ADD COLUMN delivery_fee_minor INTEGER NOT NULL DEFAULT 0
  CHECK (delivery_fee_minor >= 0);
`,
  },
  {
    version: 10,
    name: "honest_print_outcomes_and_attempts",
    sql: String.raw`
ALTER TABLE orders ADD COLUMN print_attempt_count INTEGER NOT NULL DEFAULT 0;

UPDATE orders
SET print_attempt_count = COALESCE((
      SELECT SUM(pj.attempts)
      FROM print_jobs pj
      WHERE pj.order_id = orders.id
    ), 0),
    print_count = COALESCE((
      SELECT COUNT(*)
      FROM print_jobs pj
      WHERE pj.order_id = orders.id AND pj.status = 'PRINTED'
    ), 0),
    printed_at = (
      SELECT MIN(pj.printed_at)
      FROM print_jobs pj
      WHERE pj.order_id = orders.id AND pj.status = 'PRINTED'
    );

CREATE INDEX IF NOT EXISTS print_jobs_status_created_idx
  ON print_jobs(status, created_at);
`,
  },
  {
    version: 11,
    name: "normalize_delivery_balances_and_claim_print_jobs",
    sql: String.raw`
UPDATE delivery_ledger
SET settled_amount_minor = amount_due_minor,
    status = 'SETTLED',
    settled_at = COALESCE(settled_at, created_at),
    settlement_reason = COALESCE(settlement_reason, 'Normalización automática de saldo cero')
WHERE status = 'PENDING' AND amount_due_minor <= settled_amount_minor;

UPDATE print_jobs AS stale
SET status = 'FAILED',
    last_error = COALESCE(last_error, 'Solicitud duplicada normalizada al actualizar')
WHERE stale.status IN ('QUEUED','RECOVERING')
  AND EXISTS (
    SELECT 1 FROM print_jobs newer
    WHERE newer.order_id = stale.order_id
      AND newer.kind = stale.kind
      AND newer.status IN ('QUEUED','RECOVERING')
      AND (
        newer.created_at > stale.created_at OR
        (newer.created_at = stale.created_at AND newer.id > stale.id)
      )
  );

CREATE UNIQUE INDEX IF NOT EXISTS print_jobs_one_active_per_kind_idx
  ON print_jobs(order_id, kind)
  WHERE status IN ('QUEUED','RECOVERING');
`,
  },
  {
    version: 12,
    name: "customer_profiles_lifecycle_and_preferences",
    sql: String.raw`
ALTER TABLE customers ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE customers ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE customers ADD COLUMN preferences TEXT;
ALTER TABLE customers ADD COLUMN preferred_payment_method_code TEXT;
ALTER TABLE customers ADD COLUMN merged_into_customer_id TEXT REFERENCES customers(id);

CREATE INDEX IF NOT EXISTS customers_active_name_idx
  ON customers(active, name COLLATE NOCASE, id);
CREATE INDEX IF NOT EXISTS orders_customer_created_idx
  ON orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS customer_addresses_customer_idx
  ON customer_addresses(customer_id, is_default DESC, created_at);
`,
  },
  {
    version: 13,
    name: "persistent_idempotency_and_terminal_identity",
    sql: String.raw`
CREATE TABLE IF NOT EXISTS command_receipts (
  idempotency_key TEXT PRIMARY KEY,
  terminal_id TEXT NOT NULL,
  cash_session_id TEXT,
  operation TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS','FAILED')),
  persisted_result_json TEXT,
  error_reason TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS command_receipts_terminal_idx ON command_receipts(terminal_id, created_at);
`,
  },
  {
    version: 14,
    name: "cash_movements_reversals",
    sql: String.raw`
ALTER TABLE cash_movements ADD COLUMN reference_id TEXT REFERENCES cash_movements(id);
`,
  },
  {
    version: 15,
    name: "delivery_address_notes_snapshot",
    sql: String.raw`
ALTER TABLE orders ADD COLUMN delivery_address_notes_snapshot TEXT;
`,
  },
  {
    version: 16,
    name: "retain_sensitive_audit_events_only",
    sql: String.raw`
DELETE FROM audit_log
WHERE action NOT IN (
  'CASH_OPENED',
  'CASH_INCOME',
  'CASH_EXPENSE',
  'CASH_WITHDRAWAL',
  'CASH_ADJUSTMENT',
  'CASH_CLOSED',
  'CASH_FORCE_CLOSED',
  'ORDER_ITEM_PRICE_OVERRIDDEN',
  'ORDER_EDITED_AFTER_PRINT',
  'ORDER_ITEM_REMOVED',
  'ORDER_MODIFIER_REMOVED',
  'ORDER_DISCOUNT_APPLIED',
  'PAYMENT_REFUNDED',
  'ORDER_CANCELLED',
  'CUSTOMER_ARCHIVED',
  'CUSTOMER_MERGED',
  'CUSTOMER_MERGE_RECEIVED',
  'CATEGORY_DELETED',
  'PRODUCT_UPDATED',
  'PRODUCTS_BULK_UPDATED',
  'STOCK_ADJUSTED',
  'USER_CREATED',
  'DRIVER_CREATED',
  'USER_UPDATED',
  'USER_DELETED',
  'DELIVERY_SETTLED',
  'CASH_REVERSED',
  'DELIVERY_SETTLEMENT_REVERSED',
  'TABLE_DELETED',
  'TABLE_SECTOR_DELETED',
  'SETTINGS_UPDATED'
);
`,
  },
  {
    version: 17,
    name: "editable_dining_room_layout",
    sql: String.raw`
CREATE TABLE IF NOT EXISTS table_sectors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO table_sectors(id, name, sort_order, created_at, updated_at)
VALUES ('sector-main', 'Salón', 1, datetime('now'), datetime('now'));

ALTER TABLE restaurant_tables ADD COLUMN sector_id TEXT REFERENCES table_sectors(id);
ALTER TABLE restaurant_tables ADD COLUMN layout_x REAL;
ALTER TABLE restaurant_tables ADD COLUMN layout_y REAL;
ALTER TABLE restaurant_tables ADD COLUMN layout_width REAL;
ALTER TABLE restaurant_tables ADD COLUMN layout_height REAL;
ALTER TABLE restaurant_tables ADD COLUMN shape TEXT;

UPDATE restaurant_tables
SET sector_id = 'sector-main',
    layout_x = 4 + ((number - 1) % 5) * 19,
    layout_y = 6 + (CAST((number - 1) / 5 AS INTEGER) % 4) * 23,
    layout_width = 14,
    layout_height = 17,
    shape = 'SQUARE'
WHERE sector_id IS NULL;

CREATE INDEX IF NOT EXISTS restaurant_tables_sector_idx
  ON restaurant_tables(sector_id, active, sort_order);
`,
  },
  {
    version: 18,
    name: "floor_plan_decorative_shapes",
    sql: String.raw`
CREATE TABLE IF NOT EXISTS floor_plan_shapes (
  id TEXT PRIMARY KEY,
  sector_id TEXT NOT NULL REFERENCES table_sectors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('RECTANGLE','ELLIPSE','LINE')),
  label TEXT,
  color TEXT NOT NULL,
  layout_x REAL NOT NULL,
  layout_y REAL NOT NULL,
  layout_width REAL NOT NULL,
  layout_height REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS floor_plan_shapes_sector_idx
  ON floor_plan_shapes(sector_id, sort_order, created_at);
`,
  },
  {
    version: 19,
    name: "inventory_thresholds_and_purchases",
    sql: String.raw`
ALTER TABLE products ADD COLUMN stock_target_minor INTEGER CHECK(stock_target_minor >= 0);
ALTER TABLE products ADD COLUMN stock_min_minor INTEGER CHECK(stock_min_minor >= 0);
ALTER TABLE products ADD COLUMN stock_critical_minor INTEGER CHECK(stock_critical_minor >= 0);
ALTER TABLE products ADD COLUMN image_data_url TEXT;

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  supplier_name TEXT NOT NULL,
  invoice_number TEXT,
  notes TEXT,
  total_minor INTEGER NOT NULL CHECK(total_minor >= 0),
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS purchases_created_idx
  ON purchases(created_at DESC);

CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name_snapshot TEXT NOT NULL,
  quantity_minor INTEGER NOT NULL CHECK(quantity_minor > 0),
  unit_cost_minor INTEGER NOT NULL CHECK(unit_cost_minor >= 0),
  line_total_minor INTEGER NOT NULL CHECK(line_total_minor >= 0),
  stock_before_minor INTEGER NOT NULL CHECK(stock_before_minor >= 0),
  stock_after_minor INTEGER NOT NULL CHECK(stock_after_minor >= 0)
);

CREATE INDEX IF NOT EXISTS purchase_items_purchase_idx ON purchase_items(purchase_id);
`,
  },
  {
    version: 20,
    name: "floor_plan_vector_shapes",
    sql: String.raw`
DROP INDEX IF EXISTS floor_plan_shapes_sector_idx;
ALTER TABLE floor_plan_shapes RENAME TO floor_plan_shapes_legacy;
CREATE TABLE floor_plan_shapes (
  id TEXT PRIMARY KEY,
  sector_id TEXT NOT NULL REFERENCES table_sectors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('RECTANGLE','ELLIPSE','LINE','POLYGON','POLYLINE')),
  label TEXT,
  color TEXT NOT NULL,
  layout_x REAL NOT NULL,
  layout_y REAL NOT NULL,
  layout_width REAL NOT NULL,
  layout_height REAL NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  points_json TEXT NOT NULL DEFAULT '[]',
  stroke_color TEXT NOT NULL DEFAULT '#000000',
  stroke_width REAL NOT NULL DEFAULT 2,
  fill_opacity REAL NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO floor_plan_shapes (id, sector_id, kind, label, color, layout_x, layout_y, layout_width, layout_height, sort_order, points_json, stroke_color, stroke_width, fill_opacity, created_at, updated_at)
SELECT id, sector_id, kind, label, color, layout_x, layout_y, layout_width, layout_height, sort_order, '[]', color, 2, 1, created_at, updated_at FROM floor_plan_shapes_legacy;
DROP TABLE floor_plan_shapes_legacy;
CREATE INDEX IF NOT EXISTS floor_plan_shapes_sector_idx ON floor_plan_shapes(sector_id, sort_order, created_at);
`,
  },
  {
    version: 21,
    name: "categories_stock_control_enabled",
    sql: String.raw`
ALTER TABLE categories ADD COLUMN stock_control_enabled INTEGER NOT NULL DEFAULT 1;
`,
  },
  {
    version: 22,
    name: "archive_users_with_history",
    sql: String.raw`
ALTER TABLE users ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS users_archived_idx ON users(archived, full_name);
`,
  },
  {
    version: 23,
    name: "order_change_and_delivery_payment",
    sql: String.raw`
ALTER TABLE orders ADD COLUMN change_amount_minor INTEGER DEFAULT 0;
ALTER TABLE orders ADD COLUMN change_method_code TEXT;
`,
  },
  {
    version: 24,
    name: "products_parent_product_id",
    sql: String.raw`
ALTER TABLE products ADD COLUMN parent_product_id TEXT REFERENCES products(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS products_parent_product_idx ON products(parent_product_id);
`,
  },
  {
    version: 25,
    name: "order_deposits_down_payments",
    sql: String.raw`
ALTER TABLE orders ADD COLUMN deposit_minor INTEGER NOT NULL DEFAULT 0 CHECK (deposit_minor >= 0);
ALTER TABLE orders ADD COLUMN deposit_notes TEXT;
`,
  },
  {
    version: 26,
    name: "permission_orders_deposit",
    sql: String.raw`
INSERT OR IGNORE INTO permissions (code, description) VALUES ('orders.deposit', 'Restar o registrar señas en pedidos y mesas');
INSERT OR IGNORE INTO role_permissions (role_id, permission_code)
  SELECT id, 'orders.deposit' FROM roles WHERE code IN ('ADMIN', 'MANAGER');
`,
  },
  {
    version: 27,
    name: "customer_current_accounts",
    sql: String.raw`
CREATE TABLE customer_account_charges (
  order_id TEXT PRIMARY KEY REFERENCES orders(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  created_at TEXT NOT NULL
);
CREATE INDEX customer_account_charges_customer_idx ON customer_account_charges(customer_id, created_at);
CREATE TABLE customer_account_receipts (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  cash_movement_id TEXT NOT NULL UNIQUE REFERENCES cash_movements(id),
  payment_method_id TEXT NOT NULL REFERENCES payment_methods(id),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  reference TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX customer_account_receipts_customer_idx ON customer_account_receipts(customer_id, created_at);
CREATE TABLE customer_account_allocations (
  receipt_id TEXT NOT NULL REFERENCES customer_account_receipts(id),
  order_id TEXT NOT NULL REFERENCES customer_account_charges(order_id),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  PRIMARY KEY(receipt_id, order_id)
);
CREATE INDEX customer_account_allocations_order_idx ON customer_account_allocations(order_id);
`,
  },
  {
    version: 28,
    name: "finance_expenses_and_cost_snapshots",
    sql: String.raw`
CREATE TABLE finance_product_costs (
  product_id TEXT PRIMARY KEY REFERENCES products(id),
  unit_cost_minor INTEGER NOT NULL CHECK(unit_cost_minor >= 0),
  updated_at TEXT NOT NULL
);
CREATE TABLE finance_order_item_costs (
  order_item_id TEXT PRIMARY KEY REFERENCES order_items(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id),
  unit_cost_minor INTEGER,
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  total_cost_minor INTEGER,
  source TEXT NOT NULL CHECK(source IN ('MANUAL','PURCHASE','UNKNOWN','HALVES')),
  captured_at TEXT NOT NULL
);
CREATE INDEX finance_order_item_costs_order_idx ON finance_order_item_costs(order_id);
CREATE TABLE finance_recurring (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('FIXED','PAYROLL')),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  day_of_month INTEGER NOT NULL CHECK(day_of_month BETWEEN 1 AND 31),
  start_month TEXT NOT NULL,
  employee_id TEXT REFERENCES users(id),
  active INTEGER NOT NULL DEFAULT 1,
  stop_month TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE finance_expenses (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('GENERAL','FIXED','PAYROLL')),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  incurred_on TEXT NOT NULL,
  due_on TEXT NOT NULL,
  paid_at TEXT,
  payment_method_id TEXT REFERENCES payment_methods(id),
  cash_movement_id TEXT UNIQUE REFERENCES cash_movements(id),
  employee_id TEXT REFERENCES users(id),
  recurring_id TEXT REFERENCES finance_recurring(id),
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(recurring_id, incurred_on)
);
CREATE INDEX finance_expenses_period_idx ON finance_expenses(incurred_on, kind);
INSERT OR IGNORE INTO permissions(code, description) VALUES ('finance.view','Ver informes financieros'), ('finance.manage','Gestionar gastos y costos financieros');
INSERT OR IGNORE INTO role_permissions(role_id, permission_code)
  SELECT id, 'finance.view' FROM roles WHERE code IN ('ADMIN','MANAGER');
INSERT OR IGNORE INTO role_permissions(role_id, permission_code)
  SELECT id, 'finance.manage' FROM roles WHERE code IN ('ADMIN','MANAGER');
`,
  },
  {
    version: 29,
    name: "snapshot_delivery_fee_ownership_on_payment",
    sql: String.raw`ALTER TABLE orders ADD COLUMN delivery_fee_belongs_to_driver INTEGER;
UPDATE orders SET delivery_fee_belongs_to_driver = 1 WHERE paid_minor > 0;`,
  },
  {
    version: 30,
    name: "finance_expense_recovery",
    sql: String.raw`ALTER TABLE finance_expenses ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE finance_expenses ADD COLUMN cancelled_at TEXT;
ALTER TABLE finance_expenses ADD COLUMN cancellation_reason TEXT;
ALTER TABLE finance_expenses ADD COLUMN cancelled_by_user_id TEXT REFERENCES users(id);`,
  },
  {
    version: 31,
    name: "finance_expense_payment_unmark_revision_guard",
    sql: String.raw`ALTER TABLE finance_expenses ADD COLUMN payment_revision_required INTEGER NOT NULL DEFAULT 0 CHECK (payment_revision_required IN (0, 1));`,
  },
  {
    version: 32,
    name: "finance_expense_cash_payment_corrections",
    sql: String.raw`CREATE TABLE finance_expense_payment_corrections (
  id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL REFERENCES finance_expenses(id),
  original_movement_id TEXT NOT NULL UNIQUE REFERENCES cash_movements(id),
  compensation_movement_id TEXT NOT NULL UNIQUE REFERENCES cash_movements(id),
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  authorizer_user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL
);
CREATE INDEX finance_expense_payment_corrections_expense_idx ON finance_expense_payment_corrections(expense_id, created_at);`,
  },
  {
    version: 33,
    name: "finance_expense_returns",
    sql: String.raw`CREATE TABLE finance_expense_returns (
  id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL UNIQUE REFERENCES finance_expenses(id),
  cash_movement_id TEXT UNIQUE REFERENCES cash_movements(id),
  original_movement_id TEXT REFERENCES cash_movements(id),
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  authorizer_user_id TEXT REFERENCES users(id),
  amount_minor INTEGER NOT NULL CHECK(amount_minor > 0),
  title_snapshot TEXT NOT NULL,
  category_snapshot TEXT NOT NULL,
  paid_at_snapshot TEXT NOT NULL,
  original_payment_method_id TEXT REFERENCES payment_methods(id),
  original_payment_method_code TEXT,
  original_payment_method_name TEXT,
  destination TEXT NOT NULL CHECK(destination IN ('CASH_SESSION','EXTERNAL')),
  payment_method_id TEXT NOT NULL REFERENCES payment_methods(id),
  payment_method_code TEXT NOT NULL,
  payment_method_name TEXT NOT NULL,
  affects_cash INTEGER NOT NULL CHECK(affects_cash IN (0,1)),
  cash_session_id TEXT REFERENCES cash_sessions(id),
  cash_session_number INTEGER,
  reason TEXT NOT NULL,
  received_on TEXT NOT NULL,
  received_at TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL
);
CREATE INDEX finance_expense_returns_received_idx ON finance_expense_returns(received_on, received_at);
INSERT OR IGNORE INTO permissions(code,description) VALUES ('cash.income','Autorizar ingresos en caja');
INSERT OR IGNORE INTO role_permissions(role_id,permission_code)
  SELECT id,'cash.income' FROM roles WHERE code IN ('ADMIN','MANAGER');`,
  },
  {
    version: 34,
    name: "finance_expense_closed_payment_corrections",
    sql: String.raw`CREATE TABLE finance_expense_closed_payment_corrections (
  id TEXT PRIMARY KEY,
  expense_id TEXT NOT NULL REFERENCES finance_expenses(id),
  original_movement_id TEXT NOT NULL UNIQUE REFERENCES cash_movements(id),
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  authorizer_user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL
);
CREATE INDEX finance_expense_closed_payment_corrections_expense_idx ON finance_expense_closed_payment_corrections(expense_id, created_at);`,
  },
  {
    version: 35,
    name: "purchase_metadata_revision",
    sql: String.raw`ALTER TABLE purchases ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;`,
  },
  {
    version: 36,
    name: "purchase_item_cost_corrections",
    sql: String.raw`CREATE TABLE purchase_item_cost_corrections (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id),
  purchase_item_id TEXT NOT NULL REFERENCES purchase_items(id),
  previous_unit_cost_minor INTEGER NOT NULL CHECK(previous_unit_cost_minor >= 0),
  corrected_unit_cost_minor INTEGER NOT NULL CHECK(corrected_unit_cost_minor >= 0),
  previous_line_total_minor INTEGER NOT NULL CHECK(previous_line_total_minor >= 0),
  corrected_line_total_minor INTEGER NOT NULL CHECK(corrected_line_total_minor >= 0),
  purchase_revision INTEGER NOT NULL CHECK(purchase_revision > 0),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  authorizer_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE(purchase_id, purchase_revision)
);
CREATE INDEX purchase_item_cost_corrections_item_idx ON purchase_item_cost_corrections(purchase_item_id, purchase_revision);
CREATE TRIGGER purchase_item_cost_corrections_no_update BEFORE UPDATE ON purchase_item_cost_corrections BEGIN SELECT RAISE(ABORT, 'purchase cost corrections are immutable'); END;
CREATE TRIGGER purchase_item_cost_corrections_no_delete BEFORE DELETE ON purchase_item_cost_corrections BEGIN SELECT RAISE(ABORT, 'purchase cost corrections are immutable'); END;`,
  },
  {
    version: 37,
    name: "purchase_item_quantity_corrections",
    sql: String.raw`CREATE TABLE purchase_item_quantity_corrections (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL REFERENCES purchases(id),
  purchase_item_id TEXT NOT NULL REFERENCES purchase_items(id),
  previous_quantity_minor INTEGER NOT NULL CHECK(previous_quantity_minor > 0),
  effective_quantity_minor INTEGER NOT NULL CHECK(effective_quantity_minor > 0),
  effective_unit_cost_minor INTEGER NOT NULL CHECK(effective_unit_cost_minor >= 0),
  previous_line_total_minor INTEGER NOT NULL CHECK(previous_line_total_minor >= 0),
  effective_line_total_minor INTEGER NOT NULL CHECK(effective_line_total_minor >= 0),
  purchase_revision INTEGER NOT NULL CHECK(purchase_revision > 0),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
  operator_user_id TEXT NOT NULL REFERENCES users(id),
  authorizer_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE(purchase_id, purchase_revision)
);
CREATE INDEX purchase_item_quantity_corrections_item_idx ON purchase_item_quantity_corrections(purchase_item_id, purchase_revision);
CREATE TRIGGER purchase_item_quantity_corrections_no_update BEFORE UPDATE ON purchase_item_quantity_corrections BEGIN SELECT RAISE(ABORT, 'purchase quantity corrections are immutable'); END;
CREATE TRIGGER purchase_item_quantity_corrections_no_delete BEFORE DELETE ON purchase_item_quantity_corrections BEGIN SELECT RAISE(ABORT, 'purchase quantity corrections are immutable'); END;`,
  },
  {
    version: 38,
    name: "dining_room_service_tracking",
    sql: String.raw`ALTER TABLE orders ADD COLUMN service_pending_since TEXT;
ALTER TABLE orders ADD COLUMN served_at TEXT;
ALTER TABLE orders ADD COLUMN service_revision INTEGER NOT NULL DEFAULT 0;

UPDATE orders
SET service_pending_since = created_at, service_revision = 1
WHERE type = 'DINE_IN' AND lifecycle_status = 'CONFIRMED'
  AND operational_status NOT IN ('DELIVERED','CANCELLED')
  AND EXISTS (SELECT 1 FROM order_items WHERE order_items.order_id = orders.id);

CREATE TRIGGER orders_service_confirmed_items
AFTER UPDATE OF lifecycle_status ON orders
WHEN NEW.type = 'DINE_IN' AND NEW.lifecycle_status = 'CONFIRMED'
  AND NEW.operational_status NOT IN ('DELIVERED','CANCELLED')
  AND OLD.lifecycle_status <> 'CONFIRMED'
  AND EXISTS (SELECT 1 FROM order_items WHERE order_items.order_id = NEW.id)
BEGIN
  UPDATE orders SET service_pending_since = COALESCE(service_pending_since, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    served_at = NULL, service_revision = service_revision + 1 WHERE id = NEW.id;
END;

CREATE TRIGGER order_items_service_insert
AFTER INSERT ON order_items
WHEN EXISTS (SELECT 1 FROM orders WHERE id = NEW.order_id AND type = 'DINE_IN'
  AND lifecycle_status = 'CONFIRMED' AND operational_status NOT IN ('DELIVERED','CANCELLED'))
BEGIN
  UPDATE orders SET service_pending_since = COALESCE(service_pending_since, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    served_at = NULL, service_revision = service_revision + 1 WHERE id = NEW.order_id;
END;

CREATE TRIGGER order_items_service_quantity_increase
AFTER UPDATE OF quantity ON order_items
WHEN NEW.quantity > OLD.quantity AND EXISTS (SELECT 1 FROM orders WHERE id = NEW.order_id AND type = 'DINE_IN'
  AND lifecycle_status = 'CONFIRMED' AND operational_status NOT IN ('DELIVERED','CANCELLED'))
BEGIN
  UPDATE orders SET service_pending_since = COALESCE(service_pending_since, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    served_at = NULL, service_revision = service_revision + 1 WHERE id = NEW.order_id;
END;

CREATE TRIGGER order_items_service_delete_last
AFTER DELETE ON order_items
WHEN NOT EXISTS (SELECT 1 FROM order_items WHERE order_id = OLD.order_id)
  AND EXISTS (SELECT 1 FROM orders WHERE id = OLD.order_id AND type = 'DINE_IN')
BEGIN
  UPDATE orders SET service_pending_since = NULL, served_at = NULL,
    service_revision = service_revision + 1 WHERE id = OLD.order_id;
END;`,
  },
  {
    version: 39,
    name: "purchase_document_corrections",
    sql: String.raw`ALTER TABLE purchases ADD COLUMN cancelled_at TEXT;
ALTER TABLE purchases ADD COLUMN cancellation_reason TEXT;
CREATE TABLE purchase_cancellations (
 id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id), purchase_revision INTEGER NOT NULL,
 reason TEXT NOT NULL, operator_user_id TEXT NOT NULL REFERENCES users(id), authorizer_user_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE INDEX purchase_cancellations_purchase_idx ON purchase_cancellations(purchase_id,purchase_revision);
CREATE TRIGGER purchase_cancellations_no_update BEFORE UPDATE ON purchase_cancellations BEGIN SELECT RAISE(ABORT, 'purchase cancellations are immutable'); END;
CREATE TRIGGER purchase_cancellations_no_delete BEFORE DELETE ON purchase_cancellations BEGIN SELECT RAISE(ABORT, 'purchase cancellations are immutable'); END;
CREATE TABLE purchase_item_product_corrections (
 id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id), purchase_item_id TEXT NOT NULL REFERENCES purchase_items(id),
 previous_product_id TEXT NOT NULL, previous_product_name TEXT NOT NULL, corrected_product_id TEXT NOT NULL, corrected_product_name TEXT NOT NULL,
 purchase_revision INTEGER NOT NULL, reason TEXT NOT NULL, operator_user_id TEXT NOT NULL REFERENCES users(id), authorizer_user_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE INDEX purchase_item_product_corrections_item_idx ON purchase_item_product_corrections(purchase_item_id,purchase_revision);
CREATE TRIGGER purchase_item_product_corrections_no_update BEFORE UPDATE ON purchase_item_product_corrections BEGIN SELECT RAISE(ABORT, 'purchase product corrections are immutable'); END;
CREATE TRIGGER purchase_item_product_corrections_no_delete BEFORE DELETE ON purchase_item_product_corrections BEGIN SELECT RAISE(ABORT, 'purchase product corrections are immutable'); END;`,
  },
  {
    version: 40,
    name: "product_combos",
    sql: String.raw`ALTER TABLE products ADD COLUMN combo_definition_json TEXT;
ALTER TABLE order_items ADD COLUMN combo_components_json TEXT;`,
  },
  {
    version: 41,
    name: "ingredient_recipe_costs",
    sql: String.raw`CREATE TABLE ingredients (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, presentation TEXT NOT NULL, base_unit TEXT NOT NULL CHECK(base_unit IN ('KG','L','UNIT')),
 presentation_quantity_micros INTEGER NOT NULL CHECK(presentation_quantity_micros > 0), presentation_cost_minor INTEGER NOT NULL CHECK(presentation_cost_minor >= 0),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
DROP INDEX finance_order_item_costs_order_idx;
ALTER TABLE finance_order_item_costs RENAME TO finance_order_item_costs_old;
CREATE TABLE finance_order_item_costs (
 order_item_id TEXT PRIMARY KEY REFERENCES order_items(id) ON DELETE CASCADE, order_id TEXT NOT NULL REFERENCES orders(id),
 unit_cost_minor INTEGER, quantity INTEGER NOT NULL CHECK(quantity > 0), total_cost_minor INTEGER,
 source TEXT NOT NULL CHECK(source IN ('MANUAL','PURCHASE','UNKNOWN','HALVES','RECIPE')), captured_at TEXT NOT NULL
);
INSERT INTO finance_order_item_costs SELECT * FROM finance_order_item_costs_old;
DROP TABLE finance_order_item_costs_old;
CREATE INDEX finance_order_item_costs_order_idx ON finance_order_item_costs(order_id);
CREATE TABLE product_cost_recipes (
 product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE, enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), items_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL
);`,
  },
  {
    version: 42,
    name: "immutable_kitchen_print_snapshots",
    sql: String.raw`
ALTER TABLE print_jobs ADD COLUMN kitchen_snapshot_json TEXT;
CREATE INDEX IF NOT EXISTS print_jobs_kitchen_baseline_idx
  ON print_jobs(order_id, kind, status);
`,
  },
  {
    version: 43,
    name: "order_numbers_per_cash_session",
    sql: String.raw`
ALTER TABLE orders ADD COLUMN shift_number INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS orders_cash_session_shift_number_idx
  ON orders(cash_session_created_id, shift_number)
  WHERE shift_number IS NOT NULL;
`,
  },
  {
    version: 44,
    name: "web_commerce_publication_and_inbox",
    sql: String.raw`
ALTER TABLE products ADD COLUMN web_published INTEGER NOT NULL DEFAULT 0 CHECK(web_published IN (0,1));
CREATE TABLE web_order_inbox (
  store_id TEXT NOT NULL,
  id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  original_json TEXT NOT NULL,
  draft_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONFIRMED','REJECTED','REVIEW_RESTORE')),
  order_id TEXT REFERENCES orders(id),
  received_at TEXT NOT NULL,
  rejection_reason TEXT,
  PRIMARY KEY(store_id,id),
  UNIQUE(store_id,sequence)
);
CREATE TABLE web_order_cursors (store_id TEXT PRIMARY KEY, cursor INTEGER NOT NULL DEFAULT 0);
CREATE TABLE web_order_acks (store_id TEXT NOT NULL, id TEXT NOT NULL, acked_at TEXT, PRIMARY KEY(store_id,id));
CREATE INDEX web_order_inbox_pending_idx ON web_order_inbox(store_id,status,sequence);`
  },
  {
    version: 45,
    name: "waiter_mobile_sessions_and_batches",
    sql: String.raw`
CREATE TABLE waiter_challenges (id TEXT PRIMARY KEY, waiter_user_id TEXT NOT NULL REFERENCES users(id), cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id), expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE waiter_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id), expires_at TEXT NOT NULL, revoked_at TEXT, created_at TEXT NOT NULL);
CREATE INDEX waiter_sessions_user_idx ON waiter_sessions(user_id, expires_at);
CREATE TABLE waiter_batches (request_id TEXT PRIMARY KEY, session_token_hash TEXT NOT NULL REFERENCES waiter_sessions(token_hash), order_id TEXT REFERENCES orders(id), print_job_id TEXT, expected_order_id TEXT, payload_hash TEXT NOT NULL, accepted_line_ids_json TEXT NOT NULL, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL);
CREATE TABLE waiter_batch_lines (line_id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES waiter_batches(request_id), product_id TEXT NOT NULL, quantity INTEGER NOT NULL, note TEXT);
CREATE INDEX waiter_batch_session_idx ON waiter_batches(session_token_hash, created_at);
CREATE UNIQUE INDEX waiter_batches_print_job_unique ON waiter_batches(print_job_id) WHERE print_job_id IS NOT NULL;`
  },
  {
    version: 46,
    name: "waiter_delayed_batch_review",
    sql: String.raw`
CREATE TABLE waiter_pending_batches (
  request_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  table_id TEXT NOT NULL,
  table_number INTEGER NOT NULL,
  waiter_name TEXT NOT NULL,
  expected_order_id TEXT,
  submitted_at TEXT,
  received_at TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING_REVIEW','REJECTED')),
  lines_json TEXT NOT NULL
);
CREATE INDEX waiter_pending_batches_status_idx ON waiter_pending_batches(status,received_at);
CREATE TABLE waiter_pending_batch_lines (
  line_id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES waiter_pending_batches(request_id),
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  note TEXT
);`
  },
  {
    version: 47,
    name: "waiter_access_until_cash_close",
    sql: String.raw`
ALTER TABLE waiter_sessions ADD COLUMN expires_on_cash_close INTEGER NOT NULL DEFAULT 0 CHECK(expires_on_cash_close IN (0,1));
`,
  },
  {
    version: 48,
    name: "price_books_engine",
    sql: String.raw`
CREATE TABLE price_books (id TEXT PRIMARY KEY, name TEXT NOT NULL, adjustment_bps INTEGER NOT NULL CHECK(adjustment_bps BETWEEN -10000 AND 100000), is_base INTEGER NOT NULL DEFAULT 0 CHECK(is_base IN (0,1)), sort_order INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX price_books_one_base ON price_books(is_base) WHERE is_base=1;
CREATE TABLE price_book_assignments (channel TEXT PRIMARY KEY CHECK(channel IN ('SALON','TAKEAWAY','DELIVERY')), book_id TEXT NOT NULL REFERENCES price_books(id));
CREATE TABLE product_price_book_overrides (product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE, book_id TEXT NOT NULL REFERENCES price_books(id) ON DELETE CASCADE, amount_minor INTEGER NOT NULL CHECK(amount_minor >= 0), PRIMARY KEY(product_id,book_id));
CREATE TABLE product_price_book_bases (product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE, amount_minor INTEGER NOT NULL CHECK(amount_minor >= 0));
`
  },
  {
    version: 49,
    name: "price_book_rounding_increment",
    sql: String.raw`
ALTER TABLE price_books ADD COLUMN rounding_increment_minor INTEGER NOT NULL DEFAULT 1 CHECK(rounding_increment_minor IN (1,1000,10000,100000));
`,
  },
  {
    version: 50,
    name: "waiter_print_modes_and_reprints",
    sql: String.raw`
ALTER TABLE waiter_batches ADD COLUMN print_mode TEXT;
ALTER TABLE waiter_batches ADD COLUMN kitchen_snapshot_json TEXT;
ALTER TABLE waiter_pending_batches ADD COLUMN print_mode TEXT;
CREATE TABLE waiter_reprints(request_id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), table_id TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('FULL','ADDED')), print_job_id TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL);
`,
  },
  {
    version: 51,
    name: "tutorial_progress",
    sql: String.raw`
CREATE TABLE tutorial_progress (
  account_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version = 1),
  status TEXT NOT NULL CHECK(status IN ('IN_PROGRESS','SKIPPED','COMPLETED')),
  step_id TEXT NOT NULL CHECK(step_id IN ('welcome','preparation','order','payment','finish')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(account_key,user_id,version)
);`
  },
  {
    version: 52,
    name: "web_commerce_catalog_revision",
    sql: String.raw`
CREATE TABLE web_catalog_revision (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO web_catalog_revision(id, revision) VALUES (1, 0);

-- A REPLACE can remove a published row without a DELETE trigger when
-- recursive_triggers is off. Keep INSERT conservative; catalog edits are rare.
CREATE TRIGGER web_catalog_revision_products_insert AFTER INSERT ON products
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_products_delete AFTER DELETE ON products
WHEN OLD.web_published = 1
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_products_update AFTER UPDATE OF id, category_id, name, active, sort_order, stock_minor, combo_definition_json, web_published ON products
WHEN (OLD.web_published = 1 OR NEW.web_published = 1) AND (
  OLD.id IS NOT NEW.id OR OLD.category_id IS NOT NEW.category_id OR OLD.name IS NOT NEW.name
  OR OLD.active IS NOT NEW.active OR OLD.sort_order IS NOT NEW.sort_order
  OR (OLD.combo_definition_json IS NULL) != (NEW.combo_definition_json IS NULL)
  OR OLD.web_published IS NOT NEW.web_published
  OR (coalesce(OLD.stock_minor,1000) < 1000) != (coalesce(NEW.stock_minor,1000) < 1000)
)
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER web_catalog_revision_categories_insert AFTER INSERT ON categories
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_categories_delete AFTER DELETE ON categories
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_categories_update AFTER UPDATE OF id, name, active, sort_order, stock_control_enabled ON categories
WHEN OLD.id IS NOT NEW.id OR OLD.name COLLATE BINARY IS NOT NEW.name OR OLD.active IS NOT NEW.active
  OR OLD.sort_order IS NOT NEW.sort_order OR OLD.stock_control_enabled IS NOT NEW.stock_control_enabled
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER web_catalog_revision_prices_insert AFTER INSERT ON product_prices
WHEN (SELECT code FROM price_lists WHERE id = NEW.price_list_id) IN ('TAKEAWAY', 'DELIVERY')
  AND (SELECT web_published FROM products WHERE id = NEW.product_id) = 1
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_prices_delete AFTER DELETE ON product_prices
WHEN (SELECT code FROM price_lists WHERE id = OLD.price_list_id) IN ('TAKEAWAY', 'DELIVERY')
  AND (SELECT web_published FROM products WHERE id = OLD.product_id) = 1
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_prices_update AFTER UPDATE OF product_id, price_list_id, amount_minor ON product_prices
WHEN (OLD.amount_minor != NEW.amount_minor OR OLD.product_id != NEW.product_id OR OLD.price_list_id != NEW.price_list_id)
 AND (((SELECT code FROM price_lists WHERE id = OLD.price_list_id) IN ('TAKEAWAY', 'DELIVERY')
       AND (SELECT web_published FROM products WHERE id = OLD.product_id) = 1)
   OR ((SELECT code FROM price_lists WHERE id = NEW.price_list_id) IN ('TAKEAWAY', 'DELIVERY')
       AND (SELECT web_published FROM products WHERE id = NEW.product_id) = 1))
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER web_catalog_revision_price_lists_insert AFTER INSERT ON price_lists
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_price_lists_delete AFTER DELETE ON price_lists
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_price_lists_update AFTER UPDATE OF id, code ON price_lists
WHEN OLD.id IS NOT NEW.id OR OLD.code IS NOT NEW.code
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER web_catalog_revision_settings_insert AFTER INSERT ON settings
WHEN NEW.key = 'app'
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
CREATE TRIGGER web_catalog_revision_settings_delete AFTER DELETE ON settings
WHEN OLD.key = 'app'
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER web_catalog_revision_settings_update AFTER UPDATE OF key, value_json ON settings
WHEN (OLD.key = 'app' OR NEW.key = 'app') AND (OLD.key IS NOT NEW.key
  OR json_extract(OLD.value_json, '$.stockEnabled') IS NOT json_extract(NEW.value_json, '$.stockEnabled'))
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;
`
  },
  {
    version: 53,
    name: "cash_reversal_and_history_indexes",
    sql: `CREATE INDEX cash_movements_reference_idx
          ON cash_movements(reference_id) WHERE reference_id IS NOT NULL;
          CREATE INDEX cash_sessions_closed_history_idx
          ON cash_sessions(status, closed_at DESC, opened_at DESC, id DESC);`,
  },
  {
    version: 54,
    name: "delivery_dispatch_and_pending_history_indexes",
    sql: `CREATE INDEX IF NOT EXISTS orders_delivery_shift_idx
          ON orders(COALESCE(cash_session_paid_id, cash_session_created_id), driver_user_id)
          WHERE type = 'DELIVERY';
          CREATE INDEX IF NOT EXISTS delivery_outstanding_order_idx
          ON delivery_ledger(order_id) WHERE status = 'PENDING' AND amount_due_minor > settled_amount_minor;`,
  },
  {
    version: 55,
    name: "catalog_half_and_half_groups",
    sql: `
      ALTER TABLE categories ADD COLUMN half_and_half_groups_json TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE categories ADD COLUMN default_half_and_half_group_id TEXT;
      ALTER TABLE products ADD COLUMN half_and_half_group_override TEXT;
      ALTER TABLE order_items ADD COLUMN half_and_half_group_name_snapshot TEXT;
    `,
  },
  {
    version: 56,
    name: "customer_account_balance_adjustments",
    sql: "ALTER TABLE customer_account_charges ADD COLUMN adjustment_minor INTEGER NOT NULL DEFAULT 0;",
  },
  {
    version: 57,
    name: "finance_book_entries",
    sql: `CREATE TABLE finance_book_entries (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      request_key TEXT NOT NULL UNIQUE,
      entry_json TEXT NOT NULL
    );`,
  },
  {
    version: 58,
    name: "shift_audit_and_driver_remuneration",
    sql: `
      ALTER TABLE domain_events ADD COLUMN cash_session_id TEXT;
      ALTER TABLE domain_events ADD COLUMN actor_user_id TEXT;
      CREATE INDEX domain_events_shift_time_idx ON domain_events(cash_session_id, occurred_at);
      CREATE INDEX domain_events_aggregate_time_idx ON domain_events(aggregate_type, aggregate_id, occurred_at);
      CREATE TABLE shift_order_closures (
        cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
        order_id TEXT NOT NULL,
        order_json TEXT NOT NULL,
        settlement_status TEXT,
        PRIMARY KEY(cash_session_id, order_id)
      );
      CREATE INDEX shift_order_closures_order_idx ON shift_order_closures(order_id);
      ALTER TABLE orders ADD COLUMN driver_remuneration_minor INTEGER
        CHECK (driver_remuneration_minor IS NULL OR driver_remuneration_minor >= 0);
    `,
  },
  {
    version: 59,
    name: "high_volume_low_end_pos_indexes",
    sql: `
      CREATE INDEX IF NOT EXISTS orders_cash_paid_idx ON orders(cash_session_paid_id);
      CREATE INDEX IF NOT EXISTS order_item_modifiers_item_idx ON order_item_modifiers(order_item_id);
      CREATE INDEX IF NOT EXISTS order_item_halves_item_idx ON order_item_halves(order_item_id);
      CREATE INDEX IF NOT EXISTS order_item_halves_product_idx ON order_item_halves(product_id);
      CREATE INDEX IF NOT EXISTS order_items_product_idx ON order_items(product_id);
      CREATE INDEX IF NOT EXISTS purchase_items_product_purchase_idx ON purchase_items(product_id, purchase_id);
      CREATE INDEX IF NOT EXISTS cash_movements_order_idx ON cash_movements(order_id) WHERE order_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS cash_movements_change_session_idx ON cash_movements(cash_session_id) WHERE type = 'REFUND' AND reason LIKE 'Vuelto cobro pedido #%';
      CREATE INDEX IF NOT EXISTS finance_expenses_paid_due_idx ON finance_expenses(paid_at, due_on);
      CREATE INDEX IF NOT EXISTS audit_log_timestamp_idx ON audit_log(timestamp DESC, id DESC);
      CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log(action);
      CREATE INDEX IF NOT EXISTS customer_account_receipts_session_idx ON customer_account_receipts(cash_session_id) WHERE cash_session_id IS NOT NULL;
    `,
  },
  {
    version: 60,
    name: "waiter_menu_revision_counter",
    sql: `
      CREATE TABLE IF NOT EXISTS waiter_menu_revision (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL DEFAULT 1
      );
      INSERT OR IGNORE INTO waiter_menu_revision(id, revision) VALUES (1, 1);

      ${[
        "products",
        "categories",
        "product_prices",
        "price_lists",
        "price_books",
        "price_book_assignments",
        "product_price_book_bases",
        "product_price_book_overrides",
        "modifiers",
        "modifier_groups",
        "settings",
      ]
        .flatMap((table) => [
          `CREATE TRIGGER IF NOT EXISTS waiter_menu_revision_${table}_insert AFTER INSERT ON ${table} BEGIN UPDATE waiter_menu_revision SET revision = revision + 1 WHERE id = 1; END;`,
          `CREATE TRIGGER IF NOT EXISTS waiter_menu_revision_${table}_update AFTER UPDATE ON ${table} BEGIN UPDATE waiter_menu_revision SET revision = revision + 1 WHERE id = 1; END;`,
          `CREATE TRIGGER IF NOT EXISTS waiter_menu_revision_${table}_delete AFTER DELETE ON ${table} BEGIN UPDATE waiter_menu_revision SET revision = revision + 1 WHERE id = 1; END;`,
        ])
        .join("\n      ")}
    `,
  },
  {
    version: 61,
    name: "customer_search_columns_and_allocations_index",
    sql: `
      ALTER TABLE customers ADD COLUMN name_search TEXT NOT NULL DEFAULT '';
      ALTER TABLE customers ADD COLUMN notes_search TEXT NOT NULL DEFAULT '';
      ALTER TABLE customer_addresses ADD COLUMN address_search TEXT NOT NULL DEFAULT '';
      ALTER TABLE customer_addresses ADD COLUMN notes_search TEXT NOT NULL DEFAULT '';
      CREATE INDEX IF NOT EXISTS customers_active_search_idx ON customers(active, name_search);
      CREATE INDEX IF NOT EXISTS customer_addresses_customer_search_idx ON customer_addresses(customer_id, address_search, notes_search);
      CREATE INDEX IF NOT EXISTS customer_account_allocations_order_idx ON customer_account_allocations(order_id);
    `,
  },
  {
    version: 62,
    name: "same_shift_order_reopening",
    sql: `
      ALTER TABLE orders ADD COLUMN reopened_in_cash_session_id TEXT REFERENCES cash_sessions(id);
      ALTER TABLE payments ADD COLUMN voided_at TEXT;
    `,
  },
  {
    version: 63,
    name: "dining_service_tracking",
    sql: `
      ALTER TABLE orders ADD COLUMN dining_guests INTEGER
        CHECK (dining_guests IS NULL OR (typeof(dining_guests)='integer' AND dining_guests BETWEEN 1 AND 999));
      ALTER TABLE orders ADD COLUMN dining_service_id TEXT;
      CREATE TABLE dining_services (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL,
        guests INTEGER CHECK(guests IS NULL OR (typeof(guests)='integer' AND guests BETWEEN 1 AND 999)),
        business_date TEXT NOT NULL,
        table_id TEXT NOT NULL REFERENCES restaurant_tables(id),
        opened_at TEXT NOT NULL,
        released_at TEXT,
        status TEXT NOT NULL CHECK(status IN ('OPEN','COMPLETED','ABANDONED')),
        created_by_order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX dining_services_one_open_table
        ON dining_services(table_id) WHERE status='OPEN';
      CREATE INDEX dining_services_business_date_idx
        ON dining_services(business_date,status,released_at);
      CREATE INDEX dining_services_group_idx ON dining_services(group_id);
      CREATE TABLE dining_service_orders (
        service_id TEXT NOT NULL REFERENCES dining_services(id),
        order_id TEXT NOT NULL REFERENCES orders(id),
        attached_at TEXT NOT NULL,
        detached_at TEXT,
        PRIMARY KEY(service_id,order_id)
      );
      CREATE INDEX dining_service_orders_order_idx ON dining_service_orders(order_id);
    `,
  },
  {
    version: 64,
    name: "web_store_policy_snoozes_and_order_updates",
    sql: String.raw`
CREATE TABLE web_store_policy (
  id INTEGER PRIMARY KEY CHECK(id=1),
  policy_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE web_product_snoozes (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE web_order_updates (
  store_id TEXT NOT NULL,
  id TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('CONFIRMED','REJECTED')),
  total_minor INTEGER,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  PRIMARY KEY(store_id,id)
);
CREATE INDEX web_order_updates_pending_idx ON web_order_updates(store_id,sent_at,created_at);
-- Force the first post-upgrade sync even when the old cache recorded this revision.
UPDATE web_catalog_revision SET revision=revision+1 WHERE id=1;
-- Configurable combos need an explicit re-publication after upgrade; normal
-- products keep their historical publication state.
UPDATE products SET web_published=0 WHERE combo_definition_json IS NOT NULL AND web_published=1;

DROP TRIGGER IF EXISTS web_catalog_revision_products_update;
CREATE TRIGGER web_catalog_revision_products_update AFTER UPDATE OF id, category_id, name, active, sort_order, stock_minor, combo_definition_json, web_published, half_and_half_group_override ON products
WHEN (OLD.web_published = 1 OR NEW.web_published = 1) AND (
  OLD.id IS NOT NEW.id OR OLD.category_id IS NOT NEW.category_id OR OLD.name IS NOT NEW.name
  OR OLD.active IS NOT NEW.active OR OLD.sort_order IS NOT NEW.sort_order
  OR OLD.combo_definition_json IS NOT NEW.combo_definition_json
  OR OLD.web_published IS NOT NEW.web_published
  OR OLD.half_and_half_group_override IS NOT NEW.half_and_half_group_override
  OR ((coalesce(OLD.stock_minor,1000) < 1000) != (coalesce(NEW.stock_minor,1000) < 1000))
  OR (json_extract((SELECT value_json FROM settings WHERE key='app'), '$.stockEnabled') = 1
    AND (SELECT stock_control_enabled FROM categories WHERE id=OLD.category_id) = 1
    AND (SELECT stock_control_enabled FROM categories WHERE id=NEW.category_id) = 1
    AND coalesce(CAST(OLD.stock_minor / 1000 AS INTEGER), 2147483647)
      IS NOT coalesce(CAST(NEW.stock_minor / 1000 AS INTEGER), 2147483647))
)
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER web_catalog_revision_half_groups_update AFTER UPDATE OF half_and_half_groups_json, default_half_and_half_group_id ON categories
WHEN OLD.half_and_half_groups_json IS NOT NEW.half_and_half_groups_json
  OR OLD.default_half_and_half_group_id IS NOT NEW.default_half_and_half_group_id
BEGIN UPDATE web_catalog_revision SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER web_catalog_revision_half_settings_update AFTER UPDATE OF key,value_json ON settings
WHEN (OLD.key='app' OR NEW.key='app') AND (OLD.key IS NOT NEW.key OR
  json_extract(OLD.value_json,'$.halfAndHalfEnabled') IS NOT json_extract(NEW.value_json,'$.halfAndHalfEnabled') OR
  json_extract(OLD.value_json,'$.halfAndHalfPricingMode') IS NOT json_extract(NEW.value_json,'$.halfAndHalfPricingMode'))
BEGIN UPDATE web_catalog_revision SET revision=revision+1 WHERE id=1; END;

CREATE TRIGGER web_catalog_revision_policy_insert AFTER INSERT ON web_store_policy
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id=1; END;
CREATE TRIGGER web_catalog_revision_policy_update AFTER UPDATE OF policy_json ON web_store_policy
WHEN OLD.policy_json IS NOT NEW.policy_json
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id=1; END;
CREATE TRIGGER web_catalog_revision_policy_delete AFTER DELETE ON web_store_policy
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id=1; END;
CREATE TRIGGER web_catalog_revision_snooze_insert AFTER INSERT ON web_product_snoozes
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id=1; END;
CREATE TRIGGER web_catalog_revision_snooze_update AFTER UPDATE OF expires_at ON web_product_snoozes
WHEN OLD.expires_at IS NOT NEW.expires_at
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id=1; END;
CREATE TRIGGER web_catalog_revision_snooze_delete AFTER DELETE ON web_product_snoozes
BEGIN UPDATE web_catalog_revision SET revision = revision + 1 WHERE id=1; END;
`
  },
  {
    version: 65,
    name: "cashier_order_intake",
    sql: `
      ALTER TABLE waiter_challenges ADD COLUMN mode TEXT NOT NULL DEFAULT 'WAITER' CHECK(mode IN ('WAITER','CASHIER'));
      ALTER TABLE waiter_sessions ADD COLUMN mode TEXT NOT NULL DEFAULT 'WAITER' CHECK(mode IN ('WAITER','CASHIER'));
      CREATE TABLE order_intakes (
        order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
        channel TEXT NOT NULL CHECK(channel IN ('PHONE','MOBILE','WHATSAPP','COUNTER')),
        state TEXT NOT NULL CHECK(state IN ('EDITING','WAITING')),
        owner TEXT NOT NULL CHECK(owner IN ('DESKTOP','MOBILE','FREE')),
        owner_name TEXT NOT NULL,
        session_hash TEXT,
        revision INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        CHECK((owner='MOBILE') = (session_hash IS NOT NULL))
      );
      CREATE INDEX order_intakes_by_session ON order_intakes(session_hash) WHERE session_hash IS NOT NULL;
      CREATE TRIGGER release_cashier_drafts AFTER UPDATE OF revoked_at ON waiter_sessions
      WHEN NEW.mode='CASHIER' AND NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL
      BEGIN
        UPDATE order_intakes SET owner='FREE', owner_name='', session_hash=NULL,
          revision=revision+1, updated_at=NEW.revoked_at
        WHERE session_hash=NEW.token_hash AND order_id IN (SELECT id FROM orders WHERE lifecycle_status='DRAFT');
      END;
    `,
  },
  {
    version: 66,
    name: "optional_dynamic_qr_payments",
    sql: `
      CREATE TABLE mp_qr_intents (
        id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
        cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
        actor_id TEXT NOT NULL REFERENCES users(id), order_version INTEGER NOT NULL,
        amount_minor INTEGER NOT NULL CHECK(amount_minor>0), test INTEGER NOT NULL CHECK(test IN (0,1)),
        seller_id TEXT NOT NULL, pos_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('CREATING','PENDING','PAID','TEST_APPROVED','CANCELED','EXPIRED','REJECTED')),
        remote_id TEXT UNIQUE, transaction_id TEXT UNIQUE, payment_ref TEXT UNIQUE,
        qr_data TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        local_payment_id TEXT UNIQUE REFERENCES payments(id),
        release_source TEXT UNIQUE, released_at TEXT, net_minor INTEGER,
        reconciled_at TEXT, reconciled_by TEXT REFERENCES users(id)
      );
      CREATE UNIQUE INDEX mp_qr_active ON mp_qr_intents(order_id) WHERE state IN ('CREATING','PENDING');
      CREATE INDEX mp_qr_recent ON mp_qr_intents(created_at DESC);
      CREATE TRIGGER mp_qr_order_guard BEFORE UPDATE OF version, total_minor, paid_minor, lifecycle_status, operational_status ON orders
      WHEN EXISTS(SELECT 1 FROM mp_qr_intents WHERE order_id=OLD.id AND state IN ('CREATING','PENDING'))
      BEGIN SELECT RAISE(ABORT,'Hay un QR pendiente. Consultá o cancelá el QR antes de modificar o cobrar el pedido.'); END;
      CREATE TRIGGER mp_qr_cash_guard BEFORE UPDATE OF status ON cash_sessions
      WHEN NEW.status='CLOSED' AND EXISTS(SELECT 1 FROM mp_qr_intents WHERE cash_session_id=OLD.id AND state IN ('CREATING','PENDING'))
      BEGIN SELECT RAISE(ABORT,'Hay cobros QR pendientes. Revisalos antes de cerrar la caja.'); END;
      CREATE TRIGGER mp_qr_refund_guard BEFORE INSERT ON payment_refunds
      WHEN EXISTS(SELECT 1 FROM mp_qr_intents WHERE local_payment_id=NEW.payment_id)
      BEGIN SELECT RAISE(ABORT,'Este cobro es de Mercado Pago. No se admite una devolución solo local.'); END;
      CREATE TRIGGER mp_qr_void_guard BEFORE UPDATE OF voided_at ON payments
      WHEN NEW.voided_at IS NOT NULL AND EXISTS(SELECT 1 FROM mp_qr_intents WHERE local_payment_id=OLD.id)
      BEGIN SELECT RAISE(ABORT,'Este cobro es de Mercado Pago. No se puede anular solo en caja.'); END;
    `,
  },
  {
    version: 67,
    name: "fiscal_vat_snapshots",
    sql: `
      CREATE TABLE fiscal_vat_rules (
        kind TEXT NOT NULL CHECK(kind IN ('PRODUCT','MODIFIER','DELIVERY')),
        subject_id TEXT NOT NULL,
        code TEXT NOT NULL CHECK(code IN ('IVA_0','IVA_2_5','IVA_5','IVA_10_5','IVA_21','IVA_27','EXEMPT','NON_TAXED')),
        PRIMARY KEY(kind, subject_id)
      ) WITHOUT ROWID;
      CREATE TRIGGER fiscal_vat_remove_product AFTER DELETE ON products
      BEGIN DELETE FROM fiscal_vat_rules WHERE kind='PRODUCT' AND subject_id=OLD.id; END;
      CREATE TRIGGER fiscal_vat_remove_modifier AFTER DELETE ON modifiers
      BEGIN DELETE FROM fiscal_vat_rules WHERE kind='MODIFIER' AND subject_id=OLD.id; END;
      -- Never backfill previous sales with the current catalog.
      ALTER TABLE order_items ADD COLUMN fiscal_vat_snapshot TEXT;
      ALTER TABLE order_item_modifiers ADD COLUMN fiscal_vat_snapshot TEXT;
      ALTER TABLE orders ADD COLUMN delivery_vat_snapshot TEXT;
    `,
  },
  {
    version: 68,
    name: "isolated_fiscal_simulator",
    sql: `
      -- Local exercise only. These counters and answers are never fiscal records.
      CREATE TABLE fiscal_sim_attempts (
        id TEXT PRIMARY KEY,
        environment TEXT NOT NULL DEFAULT 'SIMULATION' CHECK(environment='SIMULATION'),
        order_id TEXT NOT NULL, order_number INTEGER NOT NULL, order_version INTEGER NOT NULL,
        issuer_key TEXT NOT NULL, point INTEGER NOT NULL CHECK(point BETWEEN 1 AND 99999),
        class TEXT NOT NULL CHECK(class IN ('A','B','C')), serial INTEGER NOT NULL CHECK(serial>0),
        amount_minor INTEGER NOT NULL CHECK(amount_minor>0), request_tag TEXT NOT NULL,
        scenario TEXT NOT NULL CHECK(scenario IN ('APPROVE','REJECT','OFFLINE','TIMEOUT')),
        state TEXT NOT NULL CHECK(state IN ('PENDING','AUTHORIZED','REJECTED','NOT_FOUND','MISMATCH')),
        retry_of TEXT UNIQUE REFERENCES fiscal_sim_attempts(id),
        actor_id TEXT NOT NULL, resolved_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX fiscal_sim_order_history ON fiscal_sim_attempts(order_id);
      CREATE INDEX fiscal_sim_by_state ON fiscal_sim_attempts(state);
      CREATE UNIQUE INDEX fiscal_sim_one_per_order ON fiscal_sim_attempts(order_id)
        WHERE state IN ('PENDING','AUTHORIZED','MISMATCH');
      CREATE UNIQUE INDEX fiscal_sim_serial ON fiscal_sim_attempts(issuer_key,point,class,serial)
        WHERE state IN ('PENDING','AUTHORIZED','MISMATCH');
      CREATE UNIQUE INDEX fiscal_sim_wait ON fiscal_sim_attempts(issuer_key,point,class)
        WHERE state IN ('PENDING','MISMATCH');
      -- Independent copy of the simulated service's response. A committed
      -- answer may exist even if the POS never received it.
      CREATE TABLE fiscal_sim_responses (
        attempt_id TEXT PRIMARY KEY REFERENCES fiscal_sim_attempts(id),
        issuer_key TEXT NOT NULL, point INTEGER NOT NULL, class TEXT NOT NULL, serial INTEGER NOT NULL,
        order_id TEXT NOT NULL, amount_minor INTEGER NOT NULL, request_tag TEXT NOT NULL,
        result TEXT NOT NULL CHECK(result IN ('AUTHORIZED','REJECTED'))
      );
      CREATE UNIQUE INDEX fiscal_sim_remote_serial ON fiscal_sim_responses(issuer_key,point,class,serial)
        WHERE result='AUTHORIZED';
      CREATE UNIQUE INDEX fiscal_sim_remote_order ON fiscal_sim_responses(order_id) WHERE result='AUTHORIZED';
    `,
  },
  {
    version: 69,
    name: "fiscal_sim_documents_and_staff",
    sql: `
      CREATE TABLE fiscal_user_permissions (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        permission_code TEXT NOT NULL CHECK(permission_code IN ('fiscal.history','fiscal.simulate','fiscal.reprint','fiscal.credit')),
        allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),
        PRIMARY KEY(user_id, permission_code)
      ) WITHOUT ROWID;
      CREATE TABLE fiscal_sim_snapshots (
        attempt_id TEXT PRIMARY KEY REFERENCES fiscal_sim_attempts(id),
        snapshot_json TEXT NOT NULL
      );
      CREATE TABLE fiscal_sim_credits (
        id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
        invoice_id TEXT NOT NULL REFERENCES fiscal_sim_attempts(id),
        issuer_key TEXT NOT NULL, point INTEGER NOT NULL, class TEXT NOT NULL,
        serial INTEGER NOT NULL CHECK(serial>0),
        expected_balance INTEGER NOT NULL,
        amount_minor INTEGER NOT NULL CHECK(amount_minor BETWEEN 1 AND expected_balance),
        reason TEXT NOT NULL CHECK(reason IN ('RETURN','PRICE','CANCEL')),
        actor_id TEXT NOT NULL, created_at TEXT NOT NULL,
        UNIQUE(issuer_key,point,class,serial)
      );
      CREATE INDEX fiscal_credit_origin ON fiscal_sim_credits(invoice_id);
      CREATE INDEX fiscal_credit_date ON fiscal_sim_credits(created_at DESC, id DESC);
      CREATE INDEX fiscal_invoice_date ON fiscal_sim_attempts(created_at DESC, id DESC);
      CREATE INDEX fiscal_invoice_number ON fiscal_sim_attempts(order_number);
      CREATE TABLE fiscal_sim_copies (
        id TEXT PRIMARY KEY, document_id TEXT NOT NULL, actor_id TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PREVIEW','PRINTED','CANCELED','FAILED')),
        created_at TEXT NOT NULL
      );
      CREATE INDEX fiscal_copy_origin ON fiscal_sim_copies(document_id,status);
    `,
  },
  {
    version: 70,
    name: "fiscal_sim_deposits_and_price_shares",
    sql: `
      ALTER TABLE order_items ADD COLUMN fiscal_parts_json TEXT;
      ALTER TABLE fiscal_sim_attempts ADD COLUMN stage TEXT NOT NULL DEFAULT 'SALE' CHECK(stage IN ('SALE','DEPOSIT'));
      ALTER TABLE fiscal_sim_attempts ADD COLUMN deposit_minor INTEGER NOT NULL DEFAULT 0 CHECK(deposit_minor>=0);
      ALTER TABLE fiscal_sim_attempts ADD COLUMN deposit_origin TEXT REFERENCES fiscal_sim_attempts(id);
      ALTER TABLE fiscal_sim_attempts ADD COLUMN deposit_tag TEXT;
      ALTER TABLE fiscal_sim_responses ADD COLUMN stage TEXT NOT NULL DEFAULT 'SALE' CHECK(stage IN ('SALE','DEPOSIT'));
      DROP INDEX fiscal_sim_one_per_order;
      DROP INDEX fiscal_sim_remote_order;
      CREATE UNIQUE INDEX fiscal_sim_one_per_order ON fiscal_sim_attempts(order_id,stage)
        WHERE state IN ('PENDING','AUTHORIZED','MISMATCH');
      CREATE UNIQUE INDEX fiscal_sim_remote_order ON fiscal_sim_responses(order_id,stage) WHERE result='AUTHORIZED';
    `,
  },
  {
    version: 71,
    name: "table_customer_bill_content",
    sql: `
      ALTER TABLE print_jobs ADD COLUMN bill_content_hash TEXT;
      CREATE INDEX print_jobs_last_bill ON print_jobs(order_id, printed_at DESC)
        WHERE kind='CUSTOMER_BILL' AND status='PRINTED';
    `,
  },
  {
    version: 72,
    name: "table_split_payments",
    sql: `
      ALTER TABLE payments ADD COLUMN table_split_json TEXT;
      ALTER TABLE payments ADD COLUMN operator_name_snapshot TEXT;
      ALTER TABLE print_jobs ADD COLUMN payment_id TEXT REFERENCES payments(id);
      ALTER TABLE waiter_challenges ADD COLUMN allow_table_payments INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE waiter_sessions ADD COLUMN allow_table_payments INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE waiter_table_payment_requests (
        request_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
        order_id TEXT NOT NULL REFERENCES orders(id), payload TEXT NOT NULL,
        payment_id TEXT NOT NULL REFERENCES payments(id), print_job_id TEXT REFERENCES print_jobs(id)
      );
    `,
  },
  {
    version: 73,
    name: "product_kitchen_print_options",
    sql: `
      ALTER TABLE products ADD COLUMN print_in_kitchen INTEGER NOT NULL DEFAULT 1 CHECK(print_in_kitchen IN (0,1));
      ALTER TABLE products ADD COLUMN kitchen_name TEXT CHECK(kitchen_name IS NULL OR length(kitchen_name) <= 120);
      ALTER TABLE order_items ADD COLUMN kitchen_options_json TEXT;
    `,
  },
  {
    version: 74,
    name: "cashier_device_collection_grant",
    sql: `
      ALTER TABLE waiter_challenges ADD COLUMN allow_cashier_payments INTEGER NOT NULL DEFAULT 0
        CHECK(allow_cashier_payments=0 OR (allow_cashier_payments=1 AND mode='CASHIER'));
      ALTER TABLE waiter_sessions ADD COLUMN allow_cashier_payments INTEGER NOT NULL DEFAULT 0
        CHECK(allow_cashier_payments=0 OR (allow_cashier_payments=1 AND mode='CASHIER'));
    `,
  },
  {
    version: 75,
    name: "payment_change_for_refunds",
    sql: `
      ALTER TABLE payments ADD COLUMN change_given_minor INTEGER NOT NULL DEFAULT 0
        CHECK(change_given_minor BETWEEN 0 AND amount_minor);
    `,
  },
];
