# Rossari AR AI Assistant

> An RPA-powered **Accounts Receivable automation platform** for Rossari Biotech.  
> Customers submit payment advices → the system validates UTRs against HDFC MT940 bank statements → triggers SAP posting via Power Automate Cloud Flow.

---

## Table of Contents

1. [Overview](#overview)
2. [Architecture](#architecture)
3. [Project Structure](#project-structure)
4. [Requirements](#requirements)
5. [Environment Variables](#environment-variables)
6. [Getting Started](#getting-started)
7. [API Reference](#api-reference)
8. [Background Jobs](#background-jobs)
9. [Submission Lifecycle](#submission-lifecycle)
10. [Roles & Authentication](#roles--authentication)
11. [Docker](#docker)

---

## Overview

Rossari AR AI Assistant is a 3-tier web application that automates the manual AR payment-reconciliation process:

| Who | What they do |
|-----|-------------|
| **Customer / AR Team** | Upload payment advice (PDF/image) or fill form manually on the web UI |
| **Backend (Node.js)** | Validates UTRs against MT940 bank data, queues submissions, triggers Power Automate |
| **Power Automate + SAP** | Picks up queued records, posts to SAP, returns document number |

**Key Features:**
- OTP-based passwordless login (email OTP via Mailtrap)
- AI-powered payment advice extraction using **Google Gemini**
- Dual submission modes: *Normal (FIFO)* and *Single-Record Priority*
- Real-time queue position display on the dashboard
- MT940 bank statement ingestion from Gmail (HDFC Bank)
- UTR matching: submissions wait in `WAITING_UTR` until their bank reference is confirmed in MT940
- Admin dashboard with charts and user activity logs

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        BROWSER (React + Vite)               │
│   LoginPage  |  DashboardPage  |  PaymentForm  |  Upload    │
└─────────────────────────┬───────────────────────────────────┘
                          │ REST API (JSON / JWT)
┌─────────────────────────▼───────────────────────────────────┐
│                  BACKEND (Express.js, Node.js)              │
│  /api/auth   /api/forms   /api/master-data   /api/automation│
└─────────┬──────────────────────────────────┬────────────────┘
          │ pg Pool                           │ HTTP Webhook
┌─────────▼──────────┐             ┌──────────▼──────────────┐
│  PostgreSQL DB      │             │  Power Automate         │
│  Schema: rossari    │             │  Cloud Flow             │
└────────────────────┘             └─────────────────────────┘
          ▲
          │ pg Pool
┌─────────┴──────────────────────────────────────────────────┐
│                CRONJOB (Node.js, runs independently)        │
│   mt940_fetcher.js  — Gmail IMAP → DB                       │
│   utr_checker.js    — WAITING_UTR → PENDING  (every 15m)   │
└────────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
rpa/
├── README.md
├── TECHNICAL_DOCS.md
├── CODE_REVIEW.md
│
├── backend/                        # Express.js REST API
│   ├── server.js                   # App entry point, route wiring
│   ├── db.js                       # PostgreSQL connection pool
│   ├── .env                        # Environment variables (not committed)
│   ├── Dockerfile
│   ├── docker-compose.yml
│   ├── migration_to_queued_data.sql  # One-time DB migration script
│   ├── controllers/
│   │   ├── authController.js       # OTP send, login, logout, activity
│   │   ├── formController.js       # Form submit + get (core business logic)
│   │   ├── automationController.js # Queue / trigger / complete / status APIs
│   │   ├── masterDataController.js # Lookup lists (entities, banks, etc.)
│   │   └── mt940Controller.js      # MT940 record management
│   ├── middleware/
│   │   ├── authMiddleware.js       # JWT bearer token validation
│   │   └── basicAuthMiddleware.js  # HTTP Basic Auth (for automation endpoints)
│   ├── routes/
│   │   ├── authRoutes.js
│   │   ├── formRoutes.js
│   │   ├── automationRoutes.js
│   │   ├── masterDataRoutes.js
│   │   └── mt940Routes.js
│   ├── utils/
│   │   ├── initDb.js               # Auto-creates schema, tables, and seed data
│   │   ├── dataMapper.js           # Maps external payload format → internal schema
│   │   ├── cloudFlowTrigger.js     # HTTP POST to Power Automate webhook
│   │   └── mailSender.js           # Email via Mailtrap API
│   └── scripts/
│       └── insertSampleMT940.js    # Dev utility to seed MT940 test data
│
├── frontend/                       # React 19 + TypeScript + Vite
│   ├── index.html
│   ├── index.tsx                   # React DOM root
│   ├── App.tsx                     # Routing, auth guard, layout
│   ├── types.ts                    # TypeScript interfaces & enums
│   ├── constants.ts                # Static mock/fallback data
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── .env                        # Frontend env (API_KEY for Gemini)
│   ├── Dockerfile
│   ├── nginx.conf
│   ├── components/
│   │   ├── LoginPage.tsx           # OTP-based login flow
│   │   ├── DashboardPage.tsx       # Submission list, status, admin panel
│   │   ├── PaymentForm.tsx         # Multi-step form for payment submission
│   │   ├── UploadAdvise.tsx        # AI-powered PDF/image upload
│   │   └── AdminCharts.tsx         # Chart components for admin view
│   └── services/
│       └── geminiService.ts        # Google Gemini API integration
│
└── cronjob/                        # Standalone Node.js background scripts
    ├── .env                        # Cronjob-specific environment variables
    ├── .env.example
    ├── mt940_fetcher.js            # Gmail IMAP → MT940 → PostgreSQL
    ├── utr_checker.js              # WAITING_UTR → PENDING polling loop
    └── package.json
```

---

## Requirements

### Runtime
- **Node.js** ≥ 18.x
- **PostgreSQL** ≥ 14 (local or Docker)

### Services / Accounts
| Service | Purpose |
|---------|---------|
| [Mailtrap](https://mailtrap.io) | Transactional email for OTP delivery |
| Google Gemini API | AI document extraction & welcome briefing |
| Gmail account (IMAP App Password) | MT940 email fetching |
| Power Automate Cloud Flow URL | SAP posting trigger |

---

## Environment Variables

### `backend/.env`

| Variable | Description | Example |
|----------|-------------|---------|
| `PORT` | HTTP server port | `5000` |
| `DB_HOST` | PostgreSQL host | `localhost` |
| `DB_PORT` | PostgreSQL port | `5432` |
| `DB_NAME` | Database name | `rossaridb` |
| `DB_USER` | DB username | `postgres` |
| `DB_PASS` | DB password | `secret` |
| `JWT_SECRET` | JWT signing secret | `rossari_secret_key_2025` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `MAILTRAP_TOKEN` | Mailtrap API token | `mt_xxx...` |
| `MAILTRAP_ENDPOINT` | Mailtrap API endpoint | `https://send.api.mailtrap.io/` |
| `MT940_USER` | Basic Auth username for automation APIs | `automationuser` |
| `MT940_PASS` | Basic Auth password for automation APIs | `pass123` |
| `CLOUD_FLOW_URL` | Power Automate webhook URL | `https://prod-...logic.azure.com/...` |

### `frontend/.env`

| Variable | Description |
|----------|-------------|
| `VITE_API_URL` | Backend API base URL (optional, defaults to `/api`) |
| `API_KEY` | Google Gemini API key |

### `cronjob/.env`

| Variable | Description |
|----------|-------------|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` | Same as backend |
| `DB_SCHEMA` | PostgreSQL schema name (default: `rossari`) |
| `GMAIL_USER` | Gmail address to check for MT940 emails |
| `GMAIL_APP_PASSWORD` | Gmail App Password (16-char) |
| `MT940_SENDER` | Expected sender email from HDFC CMS |
| `MT940_SUBJECT_FILTER` | Subject keyword to match (default: `MT940`) |
| `MT940_PROCESSED_FOLDER` | Gmail folder to move processed emails to |

---

## Getting Started

### 1. Database Setup

```bash
# Create database
psql -U postgres -c "CREATE DATABASE rossaridb;"

# The schema and tables are auto-created on first backend start
```

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env   # fill in your values
npm run dev            # starts on port 5000 with nodemon
```

### 3. Frontend

```bash
cd frontend
npm install
cp .env.example .env   # set API_KEY for Gemini
npm run dev            # starts on port 5173 with Vite
```

### 4. Cronjob

```bash
cd cronjob
npm install
cp .env.example .env   # fill Gmail credentials and DB config

# Test MT940 parsing (no DB writes):
npm run fetch:test-parse

# Run MT940 fetcher once:
npm run fetch

# Run UTR checker once:
npm run utr-check

# Run UTR checker continuously (every 15 min):
npm run utr-watch
```

---

## API Reference

All endpoints return JSON. Authenticated endpoints require `Authorization: Bearer <token>`.

### Auth — `/api/auth`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/send-otp` | None | Sends OTP to provided email |
| POST | `/login` | None | Validates OTP, returns JWT token |
| POST | `/logout` | None | Records logout timestamp |
| GET | `/validate` | JWT | Validates current token |
| GET | `/activity` | JWT | Returns last 100 login/logout events |

### Forms — `/api/forms`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/` | JWT | Submit a payment form |
| GET | `/` | JWT | List all submissions (admin sees all, users see own) |
| GET | `/status/:ref_id` | JWT | Get live status + queue position |
| POST | `/status/bulk` | JWT | Get status for multiple ref_ids |

### Master Data — `/api`

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/master-data` | JWT | Returns entities, divisions, banks, credit areas, profit centers |
| GET | `/customers/:code` | JWT | Customer lookup: returns name, permitted entities, and permitted divisions |

### Automation — `/api/automation` (Basic Auth)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/queue` | Basic | Returns all PENDING queue records |
| POST | `/trigger` | Basic | Mark record(s) as PROCESSING |
| POST | `/complete` | Basic | Mark record as PROCESSED/FAILED, remove from queue (accepts `document_number` or `failure_reason`) |

### MT940 — `/api/mt940` (Basic Auth)

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/` | Basic | Add a single MT940 record |
| PUT | `/:id` | Basic | Update an existing MT940 record |
| POST | `/seed-sample` | Basic | Insert 5 sample records (dev only) |

---

## Background Jobs

### `mt940_fetcher.js`
- Connects to Gmail via IMAP (`imap.gmail.com:993`)
- Searches for emails from HDFC CMS sender
- Extracts MT940 attachments (supports ZIP, TXT, STA, DAT formats)
- Parses the MT940 format: `:61:` transaction lines + `:86:` narrative
- Inserts transactions into `rossari.mt940`, skipping duplicates
- Marks processed emails as Read and moves them to `Processed` folder

**Recommended schedule:** Daily (Windows Task Scheduler or cron)

### `utr_checker.js`
- Polls every 15 minutes by default
- Finds all submissions with `status = WAITING_UTR`
- Checks each payment item's `bankReferenceNumber` against `rossari.mt940`
- On match: promotes submission to `PENDING`

**Recommended schedule:** Continuous (`npm run utr-watch`) or every 15 minutes via Task Scheduler

---

## Submission Lifecycle

```
FORM SUBMITTED
     │
     ├── UTR found in MT940? ──NO──► WAITING_UTR ──(utr_checker finds match)──►┐
     │                                                                           │
     └─────────────YES───────────────────────────────────────────────────────►PENDING
                                                                                │
                                                               Power Automate picks up
                                                                                │
                                                                          PROCESSING
                                                                                │
                                                           ┌────────────────────┘
                                                           │
                                               ┌─────PROCESSED (SAP doc # assigned)
                                               └─────FAILED
```

---

## Roles & Authentication

| Role | Login | Can See | Can Do |
|------|-------|---------|--------|
| `USER` | OTP to any email | Own submissions only | Submit forms, check status |
| `ADMIN` | OTP to email in `rossari.admins` table | All submissions | View charts, user activity |

The default admin is seeded as `admin@rossari.com` on first run.

---

## Docker

Each tier has its own `Dockerfile` and `docker-compose.yml`:

```bash
# Backend
cd backend && docker-compose up --build

# Frontend (Nginx-served production build)
cd frontend && docker-compose up --build
```
"# fullstack_using_react" 
