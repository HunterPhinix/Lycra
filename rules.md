# Project Rules — [LYCRA] (All-in-One BD Business POS)

Read this file together with `PRD.md` before writing or modifying any code. Every rule here is non-negotiable unless explicitly overridden by the user in the current prompt.

## 1. Project Context
- **App Purpose:** A Bangla-first, multi-tenant, installable PWA Point-of-Sale and ledger SaaS for Bangladesh supporting 5 business verticals from a single codebase: Grocery, Supershop, Pharmacy, Mobile/Electronics, and Bike Showroom.
- **Locale & Currency:** BDT (`৳`), UI default Bangla (`bn`) with English (`en`) option, dates in `YYYY-MM-DD`, server "today" strictly in UTC+6 (`Asia/Dhaka`).
- **Architecture:** Multi-tenant with 1 Master DB + 1 isolated Turso DB per shop, Unified Schema across all verticals, Business Presets + Feature Flags (no vertical-specific code forks), offline-capable POS sales queue via IndexedDB.
- **Tech Stack:**
  - Backend: `[e.g., Cloudflare Workers + Hono + TypeScript + Turso HTTP/libSQL]`
  - Frontend: `[e.g., Preact + Vite + Tailwind CSS PWA — OR Vanilla JS with ES Modules]`
  - Storage / Jobs: Cloudflare R2 (batched backups)
  - Tests: `[e.g., Vitest / Node invariant test suite + SQLite smoke tests]`
- **Dependency Lock:** Do not install new libraries, ORMs, UI kits, or frameworks without asking first.

## 2. Boundaries (Do-Not-Touch Rules)
- **No Hardcoded Vertical Branching:** Never scatter `if (businessType === 'bike_showroom')` checks across core POS, ledger, or UI files. Drive all behavior through Feature Flags (`vatEnabled`, `batchTracking`, `serialTracking`, `emiEnabled`, `hideCostFromStaff`, etc.) and the central Preset config.
- **Protected Core Modules:** Do not modify authentication/token verification, subscription gating (`402`), RBAC middleware, tenant DB resolver, or core accounting transactions unless explicitly instructed.
- **No Destructive Migrations:** Never write `DROP TABLE`, `DROP COLUMN`, or destructive schema changes. All DB migrations must be additive and idempotent.
- **Scope Lock:** Only edit files directly required for the current task. Never perform unrelated formatting, renaming, or "cleanup" refactors.
-Do not modify the login page architecture
or authentication logic unless explicitly
instructed.

## 3. Security & Multi-Tenant Rules
- **Tenant Isolation:** Resolve the shop's `db_url` strictly from the authenticated tenant record in the Master DB. Never trust a `db_url`, `shopCode`, or `tenantId` passed directly in a write payload.
- **Server-Side RBAC:** Verify authentication, active subscription status, and granular staff permissions on the server for every API route. When `hideCostFromStaff` is enabled, strip `unit_cost`, `purchase_cost`, and profit fields from all API responses sent to staff—never rely on hiding them in the UI.
- **Secrets Management:** Never hardcode Turso tokens, JWT secrets, PIN peppers, admin PINs, or API keys in source files. Load all secrets from Worker bindings / `.env` and keep `.env` in `.gitignore`.
- **Input Validation & XSS:** Validate all inputs on the server (BD phone `01[3-9]XXXXXXXX`, money `≤ 2` decimals and `≤ 999,999,999.99`, qty `≤ 3` decimals, unique barcode/IMEI/chassis per shop). Escape all dynamic strings before rendering and preserve strict CSP headers.
- **Safe Error Masking:** Never leak raw SQL queries, stack traces, or Turso/network error text to the client.
- **Login authentication : check highly strict authentication

## 4. Non-Negotiable Financial & Inventory Invariants
Any code touching sales, returns, payments, stock, batches, serials, or EMI must keep all of these true inside a **single atomic DB transaction**:
1. **Customer Balance:** `customers.balance_due` always equals opening due + active invoice dues − applied receipts (floored at 0).
2. **FIFO Allocation:** Every positive customer payment is fully allocated (opening due first, then oldest active invoices/installments) or the entire transaction rolls back.
3. **Stock & Cost Integrity:** `current_stock` (and batch/serialized unit status) changes only alongside an explaining row (sale, void, partial return, purchase, or audited adjustment). Never allow negative stock unless `allowNegative = 1`.
4. **Profit & VAT:** Capture `unit_cost` (or exact serialized unit cost) at sale time. Exclude voided/returned lines and VAT from gross profit. Inventory purchases are never double-counted as daily expenses.
5. **Cash Drawer:** Track opening float + cash sales + cash receipts − cash purchases − cash supplier payments − cash expenses − cash refunds. Mobile/bank payments (bKash/Nagad/Card) never change the cash drawer.
6. **Gapless & Idempotent Writes:** Invoice and customer numbers must be gapless and incremented inside the transaction. Sales and payments must support `clientRef` idempotency so retries never create duplicates.
7. **Audit Trail:** Every sensitive write (sale, void, return, payment, stock/price edit, EMI change, staff/settings update) writes an append-only `audit_log` entry in the same transaction.

## 5. Workflow Rules
- **Plan First:** Before writing or editing any code, present a concise 3–5 step plan and list the exact files you will create or modify. Wait for confirmation on complex or schema-touching tasks.
- **One Small Feature at a Time:** Implement only the single feature or fix requested in the prompt. If a feature touches money, stock, or schema, update or verify against `PRD.md` first.
- **PWA Cache Discipline:** Whenever cached frontend shell assets change, bump the Service Worker cache version string.
- **Minimal & Readable Code:** Keep functions small, pure where possible (especially money/tax/EMI math), and free of dead code or speculative abstractions.

## 6. Error Handling & Verification
- **Clear User Messages:** Return clear, helpful Bangla error messages (with English sub-label where applicable) for validation errors (`400`), expired subscriptions (`402`), permission denials (`403`), concurrency conflicts (`409`), and offline sync failures. Never fail silently or crash the page.
- **Automated Checks:** After any change to calculations, SQL queries, or ledger/stock flows, run the financial invariant and SQL smoke tests and report the exact pass/fail result.
- **Manual Verification Checklist:** End every code change by listing 2–3 quick manual checks for me to run—always including at least one happy path and one "troublemaker" edge case (e.g., staff trying to view cost, concurrent sale on last stock unit, duplicate `clientRef`, or empty/negative input).