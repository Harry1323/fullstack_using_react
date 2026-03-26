# Code Review — Rossari AR AI Assistant

> **Reviewer:** Antigravity AI | **Date:** March 2026  
> **Scope:** Full codebase — `backend/`, `frontend/`, `cronjob/`

---

## Summary

| Category | Count |
|----------|-------|
| 🔴 Critical / Security Bugs | 3 |
| 🟠 Logic / Correctness Bugs | 4 |
| 🟡 Code Quality / Maintainability | 8 |
| 🟢 Verified Improvements / Features | 2 |

---

## 🔴 Critical / Security Issues

---

### [CRITICAL-1] Hardcoded JWT Secret Fallback

**File:** `backend/middleware/authMiddleware.js:2`, `backend/controllers/authController.js:4`

```js
const JWT_SECRET = process.env.JWT_SECRET || "rossari_secret_key_2025";
```

**Problem:** If `JWT_SECRET` is not set in `.env`, the application silently uses a publicly visible hardcoded secret. Any attacker who reads the source code (GitHub leak, etc.) can forge valid JWTs and impersonate any user, including admins.

**Fix:** Throw an error and refuse to start if `JWT_SECRET` is not set:
```js
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error("JWT_SECRET environment variable is required");
```

---

### [CRITICAL-2] OTP Has No Expiry Enforcement at Login

**File:** `backend/controllers/authController.js:53–60`

```js
const result = await db.query(
  `SELECT * FROM rossari.otp_codes WHERE email = $1 AND otp_code = $2`,
  [email, otp]
);
```

**Problem:** The OTP table has a `created_at` column but the login query **does not check the age** of the OTP. The UI says "valid for 5 minutes" but the backend places no time limit. An OTP never expires until a new one replaces it, enabling brute-force or delayed replay attacks.

**Fix:** Add a time filter to the query:
```sql
SELECT * FROM rossari.otp_codes 
WHERE email = $1 AND otp_code = $2 
AND created_at > NOW() - INTERVAL '5 minutes'
```

---

### [CRITICAL-3] No Rate Limiting on OTP Endpoint

**File:** `backend/routes/authRoutes.js`, `backend/controllers/authController.js`

**Problem:** The `POST /api/auth/send-otp` and `POST /api/auth/login` endpoints have no rate limiting. An attacker can:
- Flood the OTP endpoint to exhaust Mailtrap quota / spam users
- Brute-force the 6-digit OTP (1-in-1,000,000 per attempt, no lockout)

**Fix:** Add `express-rate-limit` middleware, e.g.:
```js
const rateLimit = require('express-rate-limit');
const otpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5 });
router.post('/send-otp', otpLimiter, authController.sendOtp);
router.post('/login', otpLimiter, authController.login);
```

---

## 🟠 Logic / Correctness Bugs

---

### [LOGIC-1] UTR Duplicate Check Only Looks at First Payment Item

**File:** `backend/controllers/formController.js:96–110`

```js
const utr = (formData.paymentDetails && formData.paymentDetails.length > 0)
  ? formData.paymentDetails[0].bankReferenceNumber  // ← only first item
  : null;
```

**Problem:** A form can have **multiple payment items** (multiple UTRs), but the MT940 lookup only checks the **first** one. If the first UTR is not in MT940 but a later one is, the submission incorrectly gets status `WAITING_UTR` even though the payment is already confirmed.

**Fix:** Check **all** UTRs against MT940, and set `PENDING` if **any** match:
```js
const utrs = (formData.paymentDetails || [])
  .map(p => p.bankReferenceNumber).filter(Boolean);

let utrNotFound = true;
if (utrs.length > 0) {
  const mt940Check = await db.query(
    `SELECT 1 FROM rossari.mt940 WHERE bank_ref_number = ANY($1) LIMIT 1`,
    [utrs]
  );
  if (mt940Check.rows.length > 0) utrNotFound = false;
}
```

---

### [LOGIC-2] `customer_code` Trailing Space in Key Name Propagates

**File:** `backend/controllers/formController.js:144,186`, `backend/utils/dataMapper.js:25`

```js
"customer_code ": formData.customerCode || "",  // trailing space in key
```

**Problem:** A trailing space in the JSON key `"customer_code "` is intentionally carried through from the external payload format. This creates a fragile contract: any downstream system (Power Automate, SAP interface) that reads this key without the space gets `undefined`, silently dropping the customer code.

**Fix:** Normalise the key to `"customer_code"` (no space) during mapping, and update `dataMapper.js` to always output the clean key:
```js
"customer_code": formData.customerCode || "",
```
Update `getForms` to read `row.form_data["customer_code "] || row.form_data.customer_code` during the transition period.

---

### [LOGIC-3] `constants.ts` Mock Data Never Matches Real Master Data

**File:** `frontend/constants.ts`

```ts
export const CUSTOMERS: Customer[] = [
  { code: "10000001", name: "Global Tech Inc." },
  ...
];
export const ENTITIES: Entity[] = [
  { code: "1000", name: "Reliance Industries Ltd" },  // wrong — DB has Rossari Biotech
  ...
];
```

**Problem:** The `constants.ts` file contains **fake/placeholder** master data that does not match the real database master data (which has entities like "Rossari Biotech Limited" and bank accounts like `21001101`). If `PaymentForm.tsx` or any component falls back to these constants instead of the API, users will see wrong options.

**Fix:** Either remove `constants.ts` entirely and always use the API, or update it to reflect real data that matches the seeded DB values. Mark clearly with a `// FALLBACK ONLY - not for production` comment.

---

### [LOGIC-4] `logout` Endpoint Uses `UPDATE ... ORDER BY ... LIMIT` Which is Invalid PostgreSQL Syntax

**File:** `backend/controllers/authController.js:94–101`

```js
await db.query(
  `UPDATE rossari.user_activity 
   SET logout_time = CURRENT_TIMESTAMP 
   WHERE email = $1 AND logout_time IS NULL 
   ORDER BY login_time DESC 
   LIMIT 1`,
  [email]
);
```

**Problem:** PostgreSQL does **not support** `ORDER BY` or `LIMIT` directly in `UPDATE` statements (unlike MySQL). This query will throw a syntax error at runtime. The error is silently swallowed by the `catch` block which still returns `{ message: "Logged out" }` to the frontend, so it appears to work — but logout times are **never recorded**.

**Fix:** Use a subquery:
```sql
UPDATE rossari.user_activity
SET logout_time = CURRENT_TIMESTAMP
WHERE id = (
  SELECT id FROM rossari.user_activity
  WHERE email = $1 AND logout_time IS NULL
  ORDER BY login_time DESC
  LIMIT 1
)
```

---

### [LOGIC-5] `isSingleRecordMode` Priority Queue Rollback Doesn't Preserve Original Order

**File:** `backend/controllers/formController.js:252–267`

```js
const existingQueue = await client.query(`SELECT ref_id FROM rossari.queued_data FOR UPDATE`);
await client.query(`DELETE FROM rossari.queued_data`);
await client.query(`INSERT INTO rossari.queued_data (ref_id) VALUES ($1)`, [formRefId]);
for (const r of existingQueue.rows) {
  await client.query(
    `INSERT INTO rossari.queued_data (ref_id) VALUES ($1) ON CONFLICT DO NOTHING`, [r.ref_id]
  );
}
```

**Problem:** The priority mode deletes and re-inserts all queue rows to put the new submission first. However, `queued_data` has no ordering column, so the "position" is computed dynamically by `submitted_at` in `submissions`. This full delete-and-re-insert is unnecessary, expensive, and holds a table lock. It also provides no actual benefit since queue ordering is computed from `submissions.submitted_at`, not insertion order in `queued_data`.

**Fix:** Simply insert into `queued_data` normally. The priority queue position is already correctly computed by the `ORDER BY` clause in `getQueue` and `triggerProcessing` using `submissions.submitted_at`. The delete-re-insert logic can be removed entirely.

---

### [LOGIC-6] `getForms` Queue Position Subquery References Wrong Table Join

**File:** `backend/controllers/formController.js:311–335`

```sql
FROM rossari.queued_data qd
JOIN rossari.submissions s2 ON s2.ref_id = qd.ref_id
WHERE s2.status = 'PENDING'
```

**Problem:** The queue position subquery counts records ahead in the queue, but it only considers `PENDING` records. Submissions in `PROCESSING` status are no longer in `queued_data` (they're removed on `completeProcessing`), so this is technically correct. However, it does not filter `qd` by only records that are actually **in the queue today** — if `queued_data` somehow has stale entries (manual DB changes, failed cleanup), positions will be wrong.

**Suggestion:** Add an explicit check: `WHERE qd.ref_id IS NOT NULL AND s2.status = 'PENDING'` is already handled by the JOIN, but consider adding `EXISTS (SELECT 1 FROM rossari.queued_data WHERE ref_id = s.ref_id)` as a guard in the outer WHERE to avoid showing queue positions for submissions not in queue.

---

## 🟡 Code Quality / Maintainability Issues

---

### [QUALITY-1] `cloudFlowTrigger.js` Has Large Commented-Out Dead Code Block

**File:** `backend/utils/cloudFlowTrigger.js:1–31`

Lines 1–31 are entirely commented-out code (a previous version of the same function). This creates confusion about which version is active.

**Fix:** Remove the commented-out block. The active implementation is lines 34–80.

---

### [QUALITY-2] `formController.js` Has Duplicated Advance/Outstanding Block

**File:** `backend/controllers/formController.js:113–217`

The form data construction for `"Advance payment"` and `"Bill payment for outstanding invoice not specific"` is **almost identical** (lines 113–161 vs if it was a third type). Only the `"Bill payment for specific invoice"` type adds `"invoice item"`. This duplication means any future change to the shared structure must be made in two places.

**Fix:** Extract a `buildDesktopPayload(formData, invoiceType, ...)` helper function.

---

### [QUALITY-3] `initDb.js` Runs ALTER TABLE on Every Startup

**File:** `backend/utils/initDb.js:62–88`

```js
await db.query(`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'SUBMITTED';`);
await db.query(`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS document_number VARCHAR(50);`);
await db.query(`ALTER TABLE submissions ADD COLUMN IF NOT EXISTS utr_not_found BOOLEAN DEFAULT FALSE;`);
```

While `IF NOT EXISTS` makes these safe and idempotent, running three `ALTER TABLE` statements on every server startup adds latency (each requires a table lock). This pattern also mixes DDL "migrations" with application startup, making it hard to track schema version.

**Recommendation:** Use a proper migration tool (e.g., `node-pg-migrate`, `Flyway`) or at minimum maintain a `schema_version` table to skip already-applied migrations.

---

### [QUALITY-4] `automationController.js` Mixed Line Endings

**File:** `backend/controllers/automationController.js`

The file mixes Windows CRLF (`\r\n`) and Unix LF (`\n`) line endings within the same file (lines 1–33 use CRLF, later sections switch to LF). This causes noisy git diffs and can cause issues in some editors/CI systems.

**Fix:** Normalise to LF (`\n`) throughout. Add a `.gitattributes` file:
```
* text=auto eol=lf
```

---

### [QUALITY-5] `frontend/constants.ts` is Imported but Master Data Comes from API

**File:** `frontend/constants.ts`, `frontend/components/PaymentForm.tsx`

`constants.ts` defines `CUSTOMERS`, `ENTITIES`, `DIVISIONS`, `BANK_ACCOUNTS` that appear to be fallback/mock data, but the actual data comes from `/api/master-data`. If `PaymentForm` only uses the API data and never falls back to constants, this file is dead code creating maintenance confusion.

**Recommendation:** Audit all imports of `constants.ts`. If its arrays are unused, delete it or document it clearly as "development fallback only".

---

### [QUALITY-6] `mailSender.js` Sender Email is Hardcoded

**File:** `backend/utils/mailSender.js:10–13`

```js
const sender = {
  email: "app.dev@gcitsolutions.com",
  name: "GCIT",
};
```

The sender email and name are hardcoded, making it difficult to change without touching source code.

**Fix:** Read from environment variables:
```js
const sender = {
  email: process.env.MAIL_FROM_EMAIL || "app.dev@gcitsolutions.com",
  name: process.env.MAIL_FROM_NAME || "GCIT",
};
```

---

### [QUALITY-7] No Error Boundary or Loading State for Gemini API Failures in Dashboard

**File:** `frontend/components/DashboardPage.tsx`

`generateWelcomeBriefing` is called on dashboard mount but if it throws after the internal try/catch (e.g., JSON parse error on unexpected response), there is no top-level React Error Boundary to prevent the entire dashboard from crashing.

**Fix:** Wrap the Gemini call in a React Error Boundary or add a top-level `try/catch` that sets a fallback state.

---

## 🟢 Minor / Suggestions

---

### [MINOR-1] `debug_env.js` Should Not Be Committed

**File:** `backend/debug_env.js`

This file likely prints environment variables for debugging. It should be in `.gitignore` or deleted to prevent accidental exposure of secrets.

---

### [MINOR-2] `mt940_fetcher.js` Uses `"ALL"` Search Instead of `"UNSEEN"` Only

**File:** `cronjob/mt940_fetcher.js:341`

```js
const searchCriteria = ["ALL", ["FROM", MT940_SENDER]];
```

The comment explains this is intentional (to catch previously seen emails). However, over time, as the inbox accumulates months of MT940 emails, every run will fetch and re-process all of them (dedup prevents actual DB duplicates, but the network overhead grows). 

**Suggestion:** Consider adding a date filter (`["SINCE", dateString]`) to limit to recent emails (e.g. last 7 days), relying on the 5-field duplicate check to handle any edge-case reruns.

---

### [MINOR-3] `verify_validation.js` in Frontend Root

**File:** `frontend/verify_validation.js`

This appears to be a one-off test/debug script in the frontend root. It should be moved to a `scripts/` directory or removed from the committed codebase.

---

### [MINOR-4] `insertSampleMT940.js` is Not Protected from Production Runs

**File:** `backend/scripts/insertSampleMT940.js`

Unlike `mt940Controller.js:addSampleRecords` which checks `process.env.NODE_ENV === 'production'`, this standalone script has no such guard. Running it directly in production would pollute the MT940 table.

**Fix:** Add the same NODE_ENV check at the top of the script.

---

### [MINOR-5] `formController.getForms` Does Not Paginate

**File:** `backend/controllers/formController.js:297–407`

The `GET /api/forms/` endpoint returns **all submissions** with no pagination or limit. For admins who can see all users' submissions, this could return thousands of rows, each containing a large `form_data` JSONB blob, causing slow queries and large payloads.

**Fix:** Add cursor-based or offset pagination:
```js
const page = parseInt(req.query.page) || 1;
const limit = parseInt(req.query.limit) || 50;
query += ` LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
params.push(limit, (page - 1) * limit);
```

---

## Summary Table

| ID | File | Severity | Description |
|----|------|----------|-------------|
| CRITICAL-1 | `authMiddleware.js`, `authController.js` | 🔴 Critical | Hardcoded JWT secret fallback |
| CRITICAL-2 | `authController.js` | 🔴 Critical | OTP never expires — no time check at login |
| CRITICAL-3 | `authRoutes.js` | 🔴 Critical | No rate limiting on OTP/login endpoints |
| LOGIC-1 | `formController.js` | 🟠 Bug | MT940 UTR check only reads first payment item |
| LOGIC-2 | `formController.js`, `dataMapper.js` | 🟠 Bug | Trailing space in `"customer_code "` JSON key |
| LOGIC-3 | `constants.ts` | 🟠 Logic | Mock data does not match real DB master data |
| LOGIC-4 | `authController.js` | 🟠 Bug | `UPDATE ... ORDER BY ... LIMIT` is invalid PostgreSQL; logout times never saved |
| LOGIC-5 | `formController.js` | 🟠 Logic | Priority queue delete-re-insert is unnecessary and holds table lock |
| LOGIC-6 | `formController.js` | 🟠 Minor Logic | Queue position subquery could show stale positions on edge cases |
| QUALITY-1 | `cloudFlowTrigger.js` | 🟡 Quality | Large dead commented-out code block |
| QUALITY-2 | `formController.js` | 🟡 Quality | Duplicated Advance/Outstanding payload builder block |
| QUALITY-3 | `initDb.js` | 🟡 Quality | ALTER TABLE on every startup; no migration versioning |
| QUALITY-4 | `automationController.js` | 🟡 Quality | Mixed CRLF/LF line endings |
| QUALITY-5 | `constants.ts` | 🟡 Quality | Possibly dead mock data imports |
| QUALITY-6 | `mailSender.js` | 🟡 Quality | Hardcoded sender email and name |
| QUALITY-7 | `DashboardPage.tsx` | 🟡 Quality | No React Error Boundary for Gemini API failures |
| MINOR-1 | `debug_env.js` | 🟢 Minor | Debug file should not be committed |
| MINOR-2 | `mt940_fetcher.js` | 🟢 Minor | `"ALL"` search may grow slow with large inbox |
| MINOR-3 | `verify_validation.js` | 🟢 Minor | Stray script in frontend root |
| MINOR-4 | `insertSampleMT940.js` | 🟢 Minor | No prod-guard on sample insert script |
| MINOR-5 | `formController.js` | 🟢 Minor | No pagination on `GET /api/forms/` |
