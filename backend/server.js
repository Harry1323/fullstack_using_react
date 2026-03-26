const express = require("express");
const cors = require("cors");
require("dotenv").config();
const initDb = require("./utils/initDb");
const authRoutes = require("./routes/authRoutes");
const formRoutes = require("./routes/formRoutes");
const masterDataRoutes = require("./routes/masterDataRoutes");
const automationRoutes = require("./routes/automationRoutes");

const app = express();
const PORT = process.env.PORT || 5000;

// CORS — restrict to configured origin in production (set CORS_ORIGIN in .env)
const corsOrigin = process.env.CORS_ORIGIN || "*";
app.use(cors({ origin: corsOrigin }));

// ── Smart body parser ──────────────────────────────────────────────────────────
// Power Automate Desktop (PAD) sometimes URL-encodes the request body even when
// Content-Type is application/json, causing express.json() to throw a 500.
// This custom middleware reads the raw body and handles both cases:
//   • Clean JSON  → parsed directly
//   • URL-encoded JSON (PAD quirk)  → decoded first, then parsed
// Falls through to express.urlencoded() for true application/x-www-form-urlencoded POSTs.
app.use((req, res, next) => {
  const ct = (req.headers["content-type"] || "").toLowerCase();
  if (!ct.includes("application/json")) return next();          // not JSON — skip

  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (!raw) { req.body = {}; return next(); }

    try {
      req.body = JSON.parse(raw);                               // normal JSON
    } catch {
      try {
        // PAD sends %7b%22refId%22... — decode then parse
        const decoded = decodeURIComponent(raw.replace(/\+/g, " "));
        req.body = JSON.parse(decoded);
      } catch {
        req.body = {};                                          // give up — controller validates
      }
    }
    next();
  });
  req.on("error", next);
});

// For true application/x-www-form-urlencoded POSTs (e.g. PAD with form content-type)
app.use(express.urlencoded({ extended: true, limit: "50mb" }));

// Initialize Database
initDb();

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/forms", formRoutes);
app.use("/api", masterDataRoutes); // serves /api/master-data and /api/customers/:code
app.use("/api/automation", automationRoutes);

// --- Background Jobs ---
// MT940 extraction  : node cronjob/mt940_fetcher.js
//   Reads sapbot@rossari.com Gmail inbox, downloads MT940 attachments from HDFC Bank,
//   parses transactions and loads into rossari.mt940. Run daily.
//
// UTR matching      : node cronjob/utr_checker.js
//   Promotes WAITING_UTR submissions to PENDING when their UTR is found in rossari.mt940.
//   Run continuously (every 15 min).

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
