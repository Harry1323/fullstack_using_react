# Technical Documentation — Rossari AR AI Assistant

> **Version:** 1.0.0 | **Last Updated:** March 2026

---

## Table of Contents

1. [Technology Stack](#technology-stack)
2. [Database Schema](#database-schema)
3. [Backend Internals](#backend-internals)
4. [Frontend Internals](#frontend-internals)
5. [Cronjob Internals](#cronjob-internals)
6. [Data Flow — Form Submission](#data-flow--form-submission)
7. [Data Flow — MT940 & UTR Matching](#data-flow--mt940--utr-matching)
8. [Priority Queue Algorithm](#priority-queue-algorithm)
9. [Security Model](#security-model)
10. [AI Integration (Gemini)](#ai-integration-gemini)
11. [Configuration Reference](#configuration-reference)

---

## Technology Stack

### Backend
| Layer | Technology | Version |
|-------|-----------|---------|
| Runtime | Node.js | ≥ 18 |
| Framework | Express.js | ^4.19 |
| Database client | pg (node-postgres) | ^8.11 |
| Auth | JSON Web Tokens | ^9.0 |
| Email | Mailtrap SDK | ^4.4 |
| HTTP client | Axios | ^1.7 |
| Process manager (dev) | Nodemon | ^3.1 |

### Frontend
| Layer | Technology | Version |
|-------|------------|---------|
| Language | TypeScript | ~5.8 |
| Framework | React | ^19 |
| Build tool | Vite | ^6 |
| Routing | react-router-dom | ^6.28 |
| Charts | Recharts | ^2.15 |
| AI SDK | @google/genai | ^1.29 |

### Cronjob
| Package | Purpose |
|---------|---------|
| node-imap | IMAP client for Gmail |
| mailparser | MIME email parser |
| adm-zip | ZIP archive extraction |
| pg | PostgreSQL client |
| dotenv | Environment config |

### Infrastructure
- **Database:** PostgreSQL (schema: `rossari`)
- **Email:** Mailtrap (transactional)
- **Cloud automation:** Microsoft Power Automate
- **AI:** Google Gemini 2.5 Flash
- **Containerisation:** Docker + Nginx (frontend)

---

## Database Schema

All tables reside in the `rossari` PostgreSQL schema.

### Core Tables

#### `otp_codes`
```sql
email       VARCHAR(255) PRIMARY KEY
otp_code    VARCHAR(6)   NOT NULL
created_at  TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
```
Stores temporary OTPs (upsert on conflict). Deleted after successful login.

#### `admins`
```sql
email  VARCHAR(255) PRIMARY KEY
```
Simple allowlist. Row presence = admin privilege.

#### `user_activity`
```sql
id           SERIAL PRIMARY KEY
email        VARCHAR(255) NOT NULL
login_time   TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
logout_time  TIMESTAMP
```
Audit log for all login/logout events.

#### `submissions`
```sql
id              UUID         PRIMARY KEY DEFAULT gen_random_uuid()
ref_id          VARCHAR(20)  UNIQUE  -- e.g. RO0000000001
user_email      VARCHAR(255) NOT NULL
invoice_type    VARCHAR(255)
customer_name   VARCHAR(255)
form_data       JSONB        NOT NULL   -- full structured payload
submitted_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP
status          VARCHAR(20)  DEFAULT 'SUBMITTED'
document_number VARCHAR(50)            -- SAP doc number, set by Cloud Flow
failure_reason  TEXT                   -- Error message from SAP (if FAILED)
utr_not_found   BOOLEAN      DEFAULT FALSE
```
**Status values:** `SUBMITTED` → `WAITING_UTR` → `PENDING` → `PROCESSING` → `PROCESSED` / `FAILED`

#### `queued_data`
```sql
ref_id  VARCHAR(20) PRIMARY KEY  -- FK → submissions.ref_id (CASCADE DELETE)
```
Lightweight join table. A record in `queued_data` means "this submission is in the automation queue".

#### `mt940`
```sql
id                    UUID PRIMARY KEY DEFAULT gen_random_uuid()
bank_account_number   VARCHAR(30)  NOT NULL
value_date            DATE         NOT NULL
transaction_type      VARCHAR(10)  CHECK IN ('Credit','Debit')
amount                NUMERIC(15,2) NOT NULL
additional_description TEXT         NOT NULL
bank_ref_number       VARCHAR(100) NOT NULL
```
Bank statement transactions parsed from HDFC MT940 emails.

### Master Data Tables
| Table | Primary Key | Purpose |
|-------|-------------|---------|
| `master_entities` | `code` | Business entities (Rossari, Buzil, …) |
| `master_divisions` | `id` (serial) | Divisions per entity |
| `master_bank_accounts` | `gl_code` | Bank → GL code mapping |
| `master_credit_control_areas` | `code` | Credit control codes |
| `master_profit_centers` | `(code, entity_code)` | Profit center → entity mapping |
#### `master_customers`
```sql
id            SERIAL PRIMARY KEY
account_number VARCHAR(255)
name          VARCHAR(255)
entity_code   VARCHAR(255)
division_code VARCHAR(255)
UNIQUE(account_number, entity_code, division_code)
```
Stores customer mapping from SAP. Note that a customer can exist multiple times if mapped to different entities or divisions.

---

## Backend Internals
...
### `controllers/masterDataController.js`
| Function | Logic |
|----------|-------|
| `getCustomer` | Queries `rossari.master_customers` by account number. Returns the generic name and an array of valid `entities` and `divisions` permitted for that specific customer code. |

---

## Backend Internals

### `server.js`
- Loads env via `dotenv`
- Applies CORS from `CORS_ORIGIN` env var (defaults to `*`)
- Sets `express.json` limit to 50 MB (for base64 image uploads if needed)
- Calls `initDb()` synchronously on startup (blocks until schema is ready)
- Registers four route groups

### `db.js`
- Creates a single `pg.Pool` shared across the process
- Hardcodes `search_path=rossari` for all connections
- Exports `{ query, pool }` — `query` for simple queries, `pool` for transactions

### `utils/initDb.js`
- Runs `CREATE TABLE IF NOT EXISTS` for every table on each server start (idempotent)
- Applies `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` for incremental migrations
- Seeds one default admin (`admin@rossari.com`) and master data on first run
- Seeds sample customers if `master_customers` is empty

### `utils/dataMapper.js`
Detects whether the incoming payload is in "external format" (from Power Automate, legacy) or "standard frontend format":
- **External indicators:** presence of `Payment Item`, `case_invoice`, or `create_by` keys
- Maps field names: `case_invoice → invoiceType`, `bank_acc_no → bankAccount`, etc.
- Extracts entity/division codes from strings like `"1000 - Rossari Biotech"`

### `utils/cloudFlowTrigger.js`
- POSTs `{ ref_id, status }` to `CLOUD_FLOW_URL`
- 30-second timeout
- Silently logs errors — fires-and-forgets (submission is saved regardless)
- Returns `{ success, status, data }` or `{ success: false, error }`

### `utils/mailSender.js`
- Uses Mailtrap API SDK (`MailtrapClient`)
- Deduplicates `to` and `cc` email lists before sending
- Returns `{ success: true }` or `{ success: false, message }`

### `controllers/authController.js`
| Function | Logic |
|----------|-------|
| `sendOtp` | Generates 6-digit OTP, upserts into `otp_codes`, emails via Mailtrap |
| `login` | Validates OTP, checks `admins` table, issues 24h JWT, deletes OTP, logs login |
| `logout` | Sets `logout_time` on the most recent open session |
| `getUserActivity` | Returns last 100 activity rows |
| `validate` | Passes through — token validity confirmed by `authMiddleware` |

### `controllers/formController.js`
`submitForm` — most complex function, ordered steps:

1. **Map payload** via `dataMapper`
2. **GL Code enrichment** — lookup `master_bank_accounts` by GL code or bank name
3. **Bank reference validation** — each `bankReferenceNumber` must match cheque (6–9 digits) or UTR (12–22 alphanumeric)
4. **Duplicate UTR check** — prevents re-submission of non-cheque references for the same user
5. **MT940 UTR check** — checks if UTR exists in `rossari.mt940` to determine initial status
6. **Build desktop-flow payload** — for Advance/Outstanding/Specific invoice types, constructor builds a structured JSON with `_id`, `tableId`, `submit_id`, `Payment Item`, `invoice item` arrays
7. **INSERT into `submissions`** — gets back `ref_id` from DB sequence
8. **Update `submit_id`** in stored `form_data` JSON with the actual `ref_id`
9. **INSERT into `queued_data`** — in priority mode (single-record), uses a transaction to push current submission to front of queue
10. **Trigger Cloud Flow** — async, fire-and-forget

`getForms` — complex SQL with correlated subquery for `queue_position`:
- Position is calculated as count of submissions ahead in queue
- Priority submissions (single-record) are always ahead of normal submissions
- Within single-record: newest first; within normal: oldest first (FIFO)

### `controllers/automationController.js`
| Function | Purpose |
|----------|---------|
| `getQueue` | Returns all `PENDING` records joined with `submissions` |
| `triggerProcessing` | Marks target records as `PROCESSING` |
| `completeProcessing` | Updates `status` + `document_number`, removes from `queued_data` |
| `getStatus` | Single-record live status with queue position |
| `getBulkStatus` | Batch status for multiple `ref_id` values |

---

## Frontend Internals

### Routing (`App.tsx`)
- Uses React Router v6 with nested `<Outlet>` pattern
- `ProtectedLayout` wraps all authenticated routes
- On mount: validates JWT against `/api/auth/validate`; clears session if invalid
- Auth state persisted in `localStorage` (`token`, `userEmail`, `userRole`)

### Component Overview

| Component | Key Features |
|-----------|-------------|
| `LoginPage.tsx` | Two-step (email → OTP). Calls `/api/auth/send-otp` then `/api/auth/login` |
| `DashboardPage.tsx` | Tabbed view: My Submissions / Admin Panel. Polls bulk status via `/api/forms/status/bulk`. Renders `AdminCharts` for admins |
| `PaymentForm.tsx` | Multi-step validated form. Three invoice types each with different field sets. Single-record toggle |
| `UploadAdvise.tsx` | File picker → Gemini extraction → auto-populate PaymentForm |
| `AdminCharts.tsx` | Recharts: bar/pie charts for submission counts and status distribution |

### TypeScript Types (`types.ts`)
```typescript
FormSubmission  // Core submission entity in UI
PaymentDetail   // bankReferenceNumber, amount, paymentDate
InvoiceDetail   // invoiceNumber, amounts, TDS, GST
InvoiceType     // ADVANCE | OUTSTANDING | SPECIFIC
AuthStep        // EMAIL | OTP
```

### `services/geminiService.ts`
Two exported async functions:
- `generateWelcomeBriefing(email)` — generates personalized greeting on dashboard
- `extractDataFromAdvise(file)` — sends base64 image to Gemini Flash, returns structured `ExtractedData`

Both functions gracefully degrade if `API_KEY` is missing.

---

## Cronjob Internals

### `mt940_fetcher.js`

#### Entry Modes
| Flag | Behaviour |
|------|-----------|
| _(none)_ | Full IMAP + DB run |
| `--test-parse` | Parse embedded sample, print table, no DB writes |
| `--db-test` | Parse embedded sample, write to DB |

#### MT940 Parsing Algorithm (`parseMT940`)
1. Extract bank account from `:25:` field
2. Scan line-by-line for `:61:` transaction lines
3. For each `:61:`, call `parse61Line` — regex extracts value date, C/D indicator, amount (comma decimal), transaction codes, customer ref, bank ref  
4. Check for **continuation line** (not starting with `:`, non-empty) → override `bank_ref_number`
5. Attach subsequent `:86:` narrative (can span multiple continuation lines) as `additional_description`
6. Insert into DB, checking 5-field composite key for duplicates

#### Email Processing
- Searches for **ALL** emails from configured MT940 sender (not just unread)
- Subject filter applied post-fetch (case-insensitive substring match)
- Attachment handling: ZIP → extract → find MT940 files inside; direct files → convert to UTF-8
- After processing: mark email `\Seen` and `MOVE` to `Processed` folder (auto-creates folder if missing)

### `utr_checker.js`
- Default polling: every 15 minutes (configurable)
- Query: `WHERE utr_not_found = TRUE AND status = 'WAITING_UTR'`
- For each submission: extract all `bankReferenceNumber` values (handles both `paymentDetails` and `Payment Item` keys)
- Single `ANY($1)` query against `mt940.bank_ref_number`
- On match: `UPDATE submissions SET utr_not_found = FALSE, status = 'PENDING'`
- Supports `--once` flag for Task Scheduler integration

---

## Data Flow — Form Submission

```
1. User fills PaymentForm (or uploads advise → Gemini extracts data)
2. POST /api/forms/
   ├── dataMapper normalises payload
   ├── GL Code lookup (master_bank_accounts)
   ├── Bank reference validation (cheque/UTR regex)
   ├── Duplicate UTR check (within user's history)
   ├── MT940 UTR check → determines initial status
   ├── Build desktop-flow JSON structure
   ├── INSERT INTO submissions (→ get ref_id)
   ├── UPDATE form_data.submit_id = ref_id
   ├── INSERT INTO queued_data (or priority-push)
   └── triggerCloudFlow({ ref_id, status }) async
3. Frontend receives { id: ref_id, status, utrNotFound }
4. Dashboard polls /api/forms/status/bulk every N seconds
```

---

## Data Flow — MT940 & UTR Matching

```
HDFC Bank CMS
     │ sends email with MT940 attachment (ZIP or TXT)
     ▼
Gmail (sapbot@rossari.com)
     │
     │ mt940_fetcher.js (daily cron)
     │   connects via IMAP, fetches from MT940_SENDER
     │   extracts :61:/:86: transaction records
     │   inserts into rossari.mt940 (dedup by 5-field key)
     │   marks email Seen + moves to Processed folder
     ▼
rossari.mt940 table
     │
     │ utr_checker.js (every 15 min)
     │   finds WAITING_UTR submissions
     │   checks bankReferenceNumber against mt940.bank_ref_number
     │   promotes matched submissions → PENDING
     ▼
PENDING queue
     │
     │ Power Automate Cloud Flow (polls /api/automation/queue)
     │   calls /api/automation/trigger to mark PROCESSING
     │   runs SAP desktop flow
     │   calls /api/automation/complete with doc number
     ▼
PROCESSED (SAP document_number stored)
```

---

## Priority Queue Algorithm

The queue supports two modes per submission, stored as `isSingleRecordMode: boolean` in `form_data`.

| Mode | Order |
|------|-------|
| Normal (FIFO) | Oldest submitted first (`submitted_at ASC`) |
| Single-Record Priority | Newest submitted first (`submitted_at DESC`) — pushes to front |

**Queue position calculation (SQL):**
```sql
COUNT(*) + 1  WHERE:
  -- higher priority always ahead
  (other.isSingleRecordMode::int > mine.isSingleRecordMode::int)
  OR (
    same priority AND
    (  if single-record: other.submitted_at > mine.submitted_at
       if normal: other.submitted_at < mine.submitted_at  )
  )
```

---

## Security Model

| Layer | Mechanism |
|-------|-----------|
| Frontend → Backend | JWT Bearer token (24h expiry), validated on every request |
| Power Automate → Backend | HTTP Basic Auth (`MT940_USER` / `MT940_PASS`) |
| OTP | 6-digit numeric, stored hashed in DB, single-use, deleted after login |
| JWT secret | `JWT_SECRET` env var (fallback hardcoded — **see CODE_REVIEW.md**) |
| CORS | Configurable via `CORS_ORIGIN` env var |
| SQL injection | All queries use parameterised `$1, $2` placeholders via pg driver |

---

## AI Integration (Gemini)

### Model: `gemini-2.5-flash`

### `generateWelcomeBriefing`
- Input: user email string
- Output: `{ title, content, items[] }` — personalised daily briefing
- Schema-constrained JSON response

### `extractDataFromAdvise`
- Input: `File` (PDF, image)
- Processing: reads as base64, sends as inline data part
- Output: `ExtractedData` — full form pre-fill with payment & invoice arrays
- Invoice number pattern: looks for `DD`, `DM`, `DG` + 10 digits
- Dates normalised to `YYYY-MM-DD`
- Gracefully adds UUIDs to list items for React key management

---

## Configuration Reference

### Submission Statuses

| Status | Meaning |
|--------|---------|
| `SUBMITTED` | Default initial status (legacy, pre-queue) |
| `WAITING_UTR` | UTR not in MT940; waiting for bank confirmation |
| `PENDING` | UTR confirmed; waiting for Cloud Flow to pick up |
| `PROCESSING` | Cloud Flow is actively posting to SAP |
| `PROCESSED` | SAP document number assigned; complete |
| `FAILED` | Cloud Flow returned failure |

### Invoice Types
| Value | Stored as |
|-------|-----------|
| Advance Payment | `"Advance payment"` |
| Outstanding (not specific) | `"Bill payment for outstanding invoice not specific"` |
| Specific Invoice | `"Bill payment for specific invoice"` |

### Bank Ref Validation Rules
| Type | Regex | Duplicate Check |
|------|-------|----------------|
| Cheque / DD | `^\d{6,9}$` | Exempt |
| UTR / NEFT / RTGS | `^[a-zA-Z0-9]{12,22}$` | Enforced (per user) |
