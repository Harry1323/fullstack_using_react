/**
 * mt940_fetcher.js — Rossari MT940 Gmail IMAP Fetcher
 * ─────────────────────────────────────────────────────────────────────────────
 * Reads sapbot@rossari.com Gmail inbox via IMAP, finds MT940 bank statement
 * attachments from HDFC CMS, parses all transactions, and loads them into
 * rossari.mt940 DB table — skipping duplicates.
 *
 * After successfully processing an email:
 *   1. Marks it as \Seen (read)
 *   2. Moves it to the "Processed" folder
 *
 * Duplicate check key: bank_account_number + value_date + amount
 *                      + bank_ref_number + additional_description
 *
 * Usage:
 *   node mt940_fetcher.js               → full IMAP + DB run
 *   node mt940_fetcher.js --test-parse  → parse built-in sample, print table, NO DB
 *   node mt940_fetcher.js --db-test     → parse built-in sample, write to DB
 */

"use strict";

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const Imap = require("node-imap");
const { simpleParser } = require("mailparser");
const AdmZip = require("adm-zip");
const { Pool } = require("pg");
const { MailtrapClient } = require("mailtrap");
const fs = require("fs");

// ── Daily Log File ─────────────────────────────────────────────────────────────
const LOG_DIR = process.env.LOG_DIR || path.join(__dirname, "logs");
if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

function getLogFilePath() {
  const d = new Date();
  const dateStr = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return path.join(LOG_DIR, `mt940_${dateStr}.txt`);
}

function appendToLogFile(line) {
  try { fs.appendFileSync(getLogFilePath(), line + '\n'); } catch (_) {}
}

// ── In-memory log capture ──────────────────────────────────────────────────────
const _origLog   = console.log.bind(console);
const _origWarn  = console.warn.bind(console);
const _origError = console.error.bind(console);
console.log   = (...a) => { const l = '[INFO]  ' + a.join(' '); _origLog(...a);   appendToLogFile(l); };
console.warn  = (...a) => { const l = '[WARN]  ' + a.join(' '); _origWarn(...a);  appendToLogFile(l); };
console.error = (...a) => { const l = '[ERROR] ' + a.join(' '); _origError(...a); appendToLogFile(l); };

async function sendMail(success) {
  try {
    const client = new MailtrapClient({
      endpoint: process.env.MAILTRAP_ENDPOINT,
      token: process.env.MAILTRAP_TOKEN,
    });
    const toEmails = (process.env.NOTIFY_TO || '').split(',').map(e => e.trim()).filter(Boolean);
    const toSet = new Set(toEmails.map(e => e.toLowerCase()));
    const ccEmails = (process.env.NOTIFY_CC || '').split(',').map(e => e.trim()).filter(e => e && !toSet.has(e.toLowerCase()));
    const now = new Date().toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'medium' });
    const subject = success ? `MT940 Extraction - Completed Successfully [${now}]` : `MT940 Extraction - Failed [${now}]`;
    const html = `
      <p>Hi Team,</p>
      <p>The MT940 Extraction has been completed successfully.</p>
      <p><i>This is a system generated email. Please do not reply on this email.</i></p>
      <p>Regards,<br/>RPA BOT.</p>
    `;
    const payload = { from: { email: 'app.dev@gcitsolutions.com', name: 'RPA BOT' }, to: toEmails.map(e => ({ email: e })), subject, html, category: 'MT940 Sync' };
    if (ccEmails.length) payload.cc = ccEmails.map(e => ({ email: e }));
    await client.send(payload);
    _origLog('Notification email sent.');
  } catch (e) {
    _origError('Failed to send email:', e.message);
  }
}

// ── Configuration ──────────────────────────────────────────────────────────────
const DB_SCHEMA = process.env.DB_SCHEMA || "rossari";

const pool = new Pool({
  host: process.env.DB_HOST || "localhost",
  port: parseInt(process.env.DB_PORT || "5432"),
  database: process.env.DB_NAME || "rossaridb",
  user: process.env.DB_USER || "postgres",
  password: process.env.DB_PASS,
  options: `-c search_path=${DB_SCHEMA}`,
});

const GMAIL_USER = process.env.GMAIL_USER;
const GMAIL_APP_PASSWORD = process.env.GMAIL_APP_PASSWORD;
const MT940_SENDER = process.env.MT940_SENDER || "CMSCollections@hdfcbank.bank.in";
const MT940_SUBJECT_FILTER = process.env.MT940_SUBJECT_FILTER || "MT940";
const PROCESSED_FOLDER = process.env.MT940_PROCESSED_FOLDER || "Processed";

// ── Logging ────────────────────────────────────────────────────────────────────
const log = {
  info: (...args) => console.log(`[${ts()}] [MT940]  INFO —`, ...args),
  warn: (...args) => console.warn(`[${ts()}] [MT940]  WARN —`, ...args),
  error: (...args) => console.error(`[${ts()}] [MT940] ERROR —`, ...args),
  ok: (...args) => console.log(`[${ts()}] [MT940]    OK —`, ...args),
  skip: (...args) => console.log(`[${ts()}] [MT940]  SKIP —`, ...args),
};
function ts() {
  return new Date().toISOString().replace("T", " ").substring(0, 19);
}

// ── MT940 Parser ───────────────────────────────────────────────────────────────

/**
 * Parse raw MT940 file content into an array of transaction objects.
 * Handles multiple accounts dynamically via the :25: field.
 *
 * @param {string} content - Raw MT940 text content
 * @returns {Array<{bank_account_number, value_date, transaction_type, amount, bank_ref_number, additional_description}>}
 */
function parseMT940(content) {
  const records = [];

  // Normalise line endings
  const text = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // ── Extract bank account number from :25: ──────────────────────────────────
  const accountMatch = text.match(/:25:([^\n]+)/);
  if (!accountMatch) {
    log.warn("Could not find :25: account number field — skipping file.");
    return records;
  }
  const bankAccountNumber = accountMatch[1].trim();
  log.info(`  Account number from :25: → "${bankAccountNumber}"`);

  // ── Split file into lines for sequential parsing ───────────────────────────
  const lines = text.split("\n");

  let i = 0;
  let pending = null; // holds parsed :61: data waiting for its :86: block

  while (i < lines.length) {
    const line = lines[i].trimEnd();

    // ── :61: Transaction line ────────────────────────────────────────────────
    if (line.startsWith(":61:")) {
      // Commit any previously assembled pending record that never got a :86:
      if (pending && pending.additional_description) {
        records.push(pending);
      }
      pending = null;

      const txRaw = line.substring(4);
      const parsed = parse61Line(txRaw, bankAccountNumber);

      if (!parsed) {
        log.warn(`  Could not parse :61: line: ${line}`);
        i++;
        continue;
      }

      // Check for continuation line (bank UTR / cheque ref)
      // Continuation lines do NOT start with ':' and are NOT empty
      if (
        i + 1 < lines.length &&
        lines[i + 1].trim().length > 0 &&
        !lines[i + 1].startsWith(":")
      ) {
        const continuation = lines[i + 1].trim();
        parsed.bank_ref_number = continuation;
        i++; // consume continuation line
      }

      pending = parsed;
      i++;
      continue;
    }

    // ── :86: Narrative / Description line ────────────────────────────────────
    if (line.startsWith(":86:") && pending) {
      let description = line.substring(4).trim();

      // Narrative can span multiple continuation lines
      let j = i + 1;
      while (
        j < lines.length &&
        lines[j].trim().length > 0 &&
        !lines[j].startsWith(":")
      ) {
        description += " " + lines[j].trim();
        j++;
      }

      pending.additional_description = description;
      records.push({ ...pending });
      pending = null;

      i = j; // skip consumed continuation lines
      continue;
    }

    i++;
  }

  // Commit any trailing pending record
  if (pending && pending.additional_description) {
    records.push(pending);
  }

  return records;
}

/**
 * Parse a single :61: transaction line.
 *
 * MT940 :61: format:
 *   YYMMDD[MMDD](C|D|CR|DR|RD|RC)(amount)(4-char-code)(customer-ref)//(bank-ref)
 *
 * Examples:
 *   2603110311CR135548,00NTRFCITIN26634505912//662895100
 *   2603110311DR5229782,10NTRF2026031180286790//1
 *   2603110311CR519200,00NCHK000098//29426200
 *   2603110311DR236,00NMSC240BC10260700042//2
 */
function parse61Line(raw, bankAccountNumber) {
  try {
    // Regex breakdown:
    //  (\d{6})         value date YYMMDD
    //  (\d{4})?        optional entry date MMDD
    //  (C|D|RD|RC|CR|DR)  debit/credit mark
    //  (\d+,\d+)       amount (European decimal comma)
    //  ([A-Z0-9]{4})   transaction type code (NTRF, NCHK, NMSC, NRTI …)
    //  (.*?)           customer reference (up to //)
    //  \/\/(.*)        bank account servicing reference
    const regex = /^(\d{6})(\d{4})?(C|D|RD|RC|CR|DR)(\d+,\d+)([A-Z0-9]{4})(.*?)\/\/(.*)$/;
    const m = raw.match(regex);

    if (!m) {
      return null;
    }

    const [, valueDateRaw, , crDrMark, amountRaw, , customerRef] = m;

    // Value date: YYMMDD → YYYY-MM-DD
    const year = "20" + valueDateRaw.substring(0, 2);
    const month = valueDateRaw.substring(2, 4);
    const day = valueDateRaw.substring(4, 6);
    const valueDate = `${year}-${month}-${day}`;

    // Transaction type
    const isCredit =
      crDrMark === "C" || crDrMark === "CR" || crDrMark === "RC";
    const transactionType = isCredit ? "Credit" : "Debit";

    // Amount: replace comma with dot for JS/DB numeric
    const amount = parseFloat(amountRaw.replace(",", "."));

    // Default bank_ref_number to customer reference;
    // will be overridden by continuation line if present
    const bankRefNumber = customerRef.trim();

    return {
      bank_account_number: bankAccountNumber,
      value_date: valueDate,
      transaction_type: transactionType,
      amount,
      bank_ref_number: bankRefNumber,
      additional_description: "", // filled by subsequent :86: line
    };
  } catch (err) {
    log.error("Error in parse61Line:", err.message, "| raw:", raw);
    return null;
  }
}

// ── Database Operations ────────────────────────────────────────────────────────

const UPSERT_SQL = `
  INSERT INTO ${DB_SCHEMA}.mt940 (
    bank_account_number,
    value_date,
    transaction_type,
    amount,
    additional_description,
    bank_ref_number
  ) VALUES ($1, $2, $3, $4, $5, $6)
  ON CONFLICT (bank_account_number, value_date, amount, bank_ref_number, additional_description)
  DO UPDATE SET
    transaction_type = EXCLUDED.transaction_type,
    updated_at = NOW()
  RETURNING id, (xmax = 0) AS inserted
`;

/**
 * Insert a batch of parsed MT940 records into the DB.
 * Skips records where the 5-field composite key already exists.
 *
 * @param {Array} records - Output of parseMT940()
 * @returns {{ inserted: number, skipped: number }}
 */
async function loadToDB(records) {
  let inserted = 0;
  let skipped = 0;

  const client = await pool.connect();
  try {
    for (const r of records) {
      // Skip non-Credit transactions
      if (r.transaction_type !== "Credit") {
        skipped++;
        continue;
      }

      // Skip records with empty description (parse issue)
      if (!r.additional_description) {
        log.warn(`  Skipping record with empty description (bank_ref: ${r.bank_ref_number})`);
        skipped++;
        continue;
      }

      // Upsert — insert or update on duplicate
      const result = await client.query(UPSERT_SQL, [
        r.bank_account_number,
        r.value_date,
        r.transaction_type,
        r.amount,
        r.additional_description,
        r.bank_ref_number,
      ]);

      if (result.rows[0].inserted) {
        log.ok(`  Inserted — ${r.transaction_type} INR ${r.amount} on ${r.value_date} | ref=${r.bank_ref_number}`);
        inserted++;
      } else {
        log.skip(`  Updated — ${r.transaction_type} ${r.amount} on ${r.value_date} ref=${r.bank_ref_number}`);
        skipped++;
      }
    }
  } finally {
    client.release();
  }

  return { inserted, skipped };
}

// ── IMAP Gmail Fetcher ─────────────────────────────────────────────────────────

/**
 * Connects to Gmail IMAP for sapbot@rossari.com, searches INBOX for
 * unread MT940 emails from the configured sender, processes each one,
 * then marks read and moves to Processed folder.
 */
function fetchFromGmail() {
  return new Promise((resolve, reject) => {
    const imap = new Imap({
      user: GMAIL_USER,
      password: GMAIL_APP_PASSWORD,
      host: "imap.gmail.com",
      port: 993,
      tls: true,
      tlsOptions: { rejectUnauthorized: false },
      authTimeout: 10000,
    });

    imap.once("ready", () => {
      log.info("IMAP connected to Gmail.");
      imap.openBox("INBOX", false /* readWrite */, async (err, box) => {
        if (err) {
          imap.end();
          return reject(err);
        }

        log.info(`INBOX opened — ${box.messages.total} messages total.`);

        // Search criteria: ALL (read and unread) from MT940 sender
        // Subject filter applied after fetch since node-imap SUBJECT search
        // can be finicky with partial matches across servers
        const searchCriteria = ["ALL", ["FROM", MT940_SENDER]];

        imap.search(searchCriteria, async (searchErr, uids) => {
          if (searchErr) {
            imap.end();
            return reject(searchErr);
          }

          if (!uids || uids.length === 0) {
            log.info("No MT940 emails found. Nothing to do.");
            imap.end();
            return resolve({ emails: 0, inserted: 0, skipped: 0 });
          }

          log.info(`Found ${uids.length} email(s) from ${MT940_SENDER}.`);

          // Fetch full message bodies
          const fetch = imap.fetch(uids, { bodies: "" });
          const emailBuffers = []; // [{uid, buffer}]

          fetch.on("message", (msg, seqno) => {
            const chunks = [];
            let msgUid = null;
            let msgBuffer = null;

            msg.on("attributes", (attrs) => {
              msgUid = attrs.uid;
            });

            msg.on("body", (stream) => {
              stream.on("data", (chunk) => chunks.push(chunk));
              stream.once("end", () => {
                msgBuffer = Buffer.concat(chunks);
              });
            });

            msg.once("end", () => {
              emailBuffers.push({ uid: msgUid, buffer: msgBuffer });
            });
          });

          fetch.once("error", (fetchErr) => {
            imap.end();
            reject(fetchErr);
          });

          fetch.once("end", async () => {
            log.info(`Fetched ${emailBuffers.length} email(s). Parsing…`);

            let totalInserted = 0;
            let totalSkipped = 0;
            let emailsProcessed = 0;

            for (const { uid, buffer } of emailBuffers) {
              try {
                const result = await processEmail(uid, buffer, imap);
                if (result) {
                  totalInserted += result.inserted;
                  totalSkipped += result.skipped;
                  emailsProcessed++;
                }
              } catch (emailErr) {
                log.error(`Error processing email UID ${uid}:`, emailErr.message);
              }
            }

            log.info(
              `All emails processed — emails: ${emailsProcessed}, ` +
              `inserted: ${totalInserted}, skipped: ${totalSkipped}`
            );

            imap.end();
            resolve({
              emails: emailsProcessed,
              inserted: totalInserted,
              skipped: totalSkipped,
            });
          });
        });
      });
    });

    imap.once("error", (err) => {
      log.error("IMAP connection error:", err.message);
      reject(err);
    });

    imap.once("end", () => {
      log.info("IMAP connection closed.");
    });

    imap.connect();
  });
}

/**
 * Process a single email:
 *  1. Parse MIME structure
 *  2. Filter by subject
 *  3. Extract MT940 attachments
 *  4. Parse and load to DB
 *  5. Mark as \Seen and move to Processed folder
 */
async function processEmail(uid, buffer, imap) {
  const parsed = await simpleParser(buffer);

  const subject = parsed.subject || "";
  log.info(`Processing email UID=${uid} | Subject: "${subject}"`);

  // Subject filter (case-insensitive)
  if (
    MT940_SUBJECT_FILTER &&
    !subject.toLowerCase().includes(MT940_SUBJECT_FILTER.toLowerCase())
  ) {
    log.skip(`  Subject doesn't match filter "${MT940_SUBJECT_FILTER}" — skipping email.`);
    return null;
  }

  // [M5 FIX] Extension check is now case-insensitive and includes .zip and .dat
  const MT940_EXTENSIONS = new Set(["txt", "sta", "mt940", "mt9", "940", "dat", "zip"]);
  const attachments = (parsed.attachments || []).filter((att) => {
    const name = (att.filename || "").toLowerCase();
    const ext = name.split(".").pop();
    return (
      MT940_EXTENSIONS.has(ext) ||
      (att.contentType && att.contentType.startsWith("text/")) ||
      (att.contentType && att.contentType === "application/zip")
    );
  });

  // If no extension-matched attachments found, try ALL attachments as MT940
  const targetAttachments =
    attachments.length > 0
      ? attachments
      : (parsed.attachments || []).filter((att) => att.content);

  if (targetAttachments.length === 0) {
    log.warn(`  No attachments found in email UID=${uid}. Skipping.`);
    return null;
  }

  let totalInserted = 0;
  let totalSkipped = 0;

  for (const att of targetAttachments) {
    const filename = att.filename || "attachment";
    log.info(`  Processing attachment: "${filename}"`);

    const ext = filename.toLowerCase().split('.').pop();
    const isZip = ext === "zip" || att.contentType === "application/zip";

    // Flatten attachments: if it's a zip, extract it; otherwise, wrap in array
    const filesToProcess = [];

    if (isZip) {
      log.info(`  Extracting ZIP archive: "${filename}"`);
      try {
        const zip = new AdmZip(att.content);
        const zipEntries = zip.getEntries();
        for (const zipEntry of zipEntries) {
          if (!zipEntry.isDirectory) {
            const innerExt = zipEntry.entryName.toLowerCase().split('.').pop();
            // Accept inner files that look like text/MT940
            if (["txt", "sta", "mt940", "mt9", "940", "dat"].includes(innerExt)) {
              filesToProcess.push({
                name: `${filename} -> ${zipEntry.entryName}`,
                content: zipEntry.getData().toString("utf-8"),
              });
            }
          }
        }
        if (filesToProcess.length === 0) {
          log.warn(`  ZIP compressed archive "${filename}" contains no apparent MT940 text files.`);
        }
      } catch (err) {
        log.error(`  Failed to extract ZIP "${filename}": ${err.message}`);
      }
    } else {
      filesToProcess.push({
        name: filename,
        content: att.content.toString("utf-8"),
      });
    }

    // Process all extracted (or direct) texts
    for (const file of filesToProcess) {
      log.info(`  Parsing file: "${file.name}"`);

      // Quick sanity check — MT940 must have :61: transaction lines
      if (!file.content.includes(":61:")) {
        log.warn(`  File "${file.name}" doesn't look like MT940 (no :61: lines). Skipping.`);
        continue;
      }

      const records = parseMT940(file.content);
      log.info(`  Parsed ${records.length} transaction(s) from "${file.name}".`);

      if (records.length === 0) {
        log.warn(`  No transactions parsed from "${file.name}".`);
        continue;
      }

      const { inserted, skipped } = await loadToDB(records);
      log.info(`  DB result — inserted: ${inserted}, skipped (duplicate): ${skipped}`);
      totalInserted += inserted;
      totalSkipped += skipped;
    }
  }

  // Mark email as \Seen (read) and move to Processed folder
  await markEmailProcessed(uid, imap);

  return { inserted: totalInserted, skipped: totalSkipped };
}

/**
 * Mark an email as read and move it to the Processed folder.
 *
 * WHY NOT imap.move():
 *   imap.move() uses UID COPY + UID STORE \Deleted + UID EXPUNGE internally.
 *   Gmail IMAP does not reliably honour UID EXPUNGE — the email gets labelled
 *   as "Processed" but the INBOX label is NOT removed, so it stays in both.
 *
 * FIX:
 *   Use plain imap.expunge() (no UID prefix) after COPY + \Deleted.
 *   Gmail correctly interprets a plain EXPUNGE to remove the INBOX label.
 */
function markEmailProcessed(uid, imap) {
  return new Promise((resolve) => {

    // Helper: copy → mark \Deleted → expunge
    const doCopyDeleteExpunge = (folderName) => {
      imap.copy(uid, folderName, (copyErr) => {
        if (copyErr) {
          log.warn(`  COPY UID=${uid} to "${folderName}" failed: ${copyErr.message}. Email left in INBOX.`);
          return resolve();
        }
        log.info(`  Copied UID=${uid} to "${folderName}".`);

        // Mark original as \Deleted so Gmail removes the INBOX label
        imap.addFlags(uid, ["\\Deleted"], (delErr) => {
          if (delErr) {
            log.warn(`  Could not mark UID=${uid} as \\Deleted: ${delErr.message}.`);
            return resolve();
          }

          // Plain EXPUNGE (not UID EXPUNGE) — this is what Gmail actually respects
          imap.expunge((expErr) => {
            if (expErr) {
              log.warn(`  Expunge failed for UID=${uid}: ${expErr.message}.`);
            } else {
              log.ok(`  Moved UID=${uid} to "${folderName}" via COPY+DELETE+EXPUNGE.`);
            }
            resolve();
          });
        });
      });
    };

    // Step 1: Mark as \Seen (best-effort)
    imap.addFlags(uid, ["\\Seen"], (flagErr) => {
      if (flagErr) {
        log.warn(`  Could not mark UID=${uid} as Seen: ${flagErr.message}`);
      } else {
        log.info(`  Marked UID=${uid} as Seen.`);
      }

      // Step 2: Try to copy to Processed; create folder first if it doesn't exist
      imap.copy(uid, PROCESSED_FOLDER, (copyErr) => {
        if (copyErr) {
          log.warn(
            `  Could not copy UID=${uid} to "${PROCESSED_FOLDER}": ${copyErr.message}. ` +
            `Attempting to create folder and retry…`
          );
          imap.addBox(PROCESSED_FOLDER, (createErr) => {
            if (createErr) {
              log.warn(`  Could not create folder "${PROCESSED_FOLDER}": ${createErr.message}. Email left in INBOX.`);
              return resolve();
            }
            log.info(`  Created folder "${PROCESSED_FOLDER}". Retrying…`);
            doCopyDeleteExpunge(PROCESSED_FOLDER);
          });
          return;
        }

        log.info(`  Copied UID=${uid} to "${PROCESSED_FOLDER}".`);

        // Step 3: Mark \Deleted and EXPUNGE — Gmail removes the INBOX label
        imap.addFlags(uid, ["\\Deleted"], (delErr) => {
          if (delErr) {
            log.warn(`  Could not mark UID=${uid} as \\Deleted: ${delErr.message}.`);
            return resolve();
          }

          imap.expunge((expErr) => {
            if (expErr) {
              log.warn(`  Expunge failed for UID=${uid}: ${expErr.message}.`);
            } else {
              log.ok(`  Moved UID=${uid} to "${PROCESSED_FOLDER}" via COPY+DELETE+EXPUNGE.`);
            }
            resolve();
          });
        });
      });
    });
  });
}


// ── Test Mode — Embedded Sample MT940 ─────────────────────────────────────────

const SAMPLE_MT940 = `{1:F01HDFCINBBAXXX0000000000}
{2:I940DUMMYBICXXXXN}
{4:
:20:02392790000037
:25:02392790000037
:28C:988
:60F:D260311INR31698200,97
:61:2603110311CR135548,00NTRFCITIN26634505912//662895100
CITIN26634505912
:86:NEFT CR-CITI0100000-BAKER HUGHES OILFIELD SER I PVT LTD-ROSSARI BIOTECH LIMITED-CITIN26634505912
:61:2603110311CR101825,00NTRFIDIBH07033239724//744285900
IDIBH07033239724
:86:NEFT CR-IDIB000B027-NEELAM CHEMICALS(INDIA)-ROSSARI BIOTECH LTD-IDIBH07033239724
:61:2603110311CR197935,00NTRFAXOIR07000903269//759065600
AXOIR07000903269
:86:NEFT CR-UTIB0000191-SALASAR TRADING CO-ROSSARI BIOTECH LTD-AXOIR07000903269
:61:2603110311CR266934,00NTRF2026031100709125//777124800
KKBKR12026031100709125
:86:RTGS CR-KKBK0000958-GUJARAT INDUSTRIAL LUBRICANTS-ROSSARI BIOTECH LTD-KKBKR12026031100709125
:61:2603110311CR519200,00NCHK000098//29426200
000098
:86:CHQ DEP - CTS CLG2 - MUMBAI CLEARING
:61:2603110311CR42055,00NTRFKKBKH26070709372//778831300
KKBKH26070709372
:86:NEFT CR-KKBK0000958-GUJARAT INDUSTRIAL LUBRICANTS-ROSSARI BIOTECH LTD-KKBKH26070709372
:61:2603110311CR70705,00NTRFKKBKH26070709801//781195900
KKBKH26070709801
:86:NEFT CR-KKBK0000958-R R CHEMICALS-ROSSARI BIOTECH LTD-KKBKH26070709801
:61:2603110311CR124077,00NTRFINDBH11035991103//787704400
INDBH11035991103
:86:NEFT CR-INDB0000006-SUSHILKUMAR CHAUDHARY-ROSSARI BIOTECH LIMITED-INDBH11035991103
:61:2603110311CR1273320,00NTRF603105051913//6088047800
603105051913
:86:RK WORLDINFOCO-172571
:61:2603110311CR320199,00NTRF000218994784//1899478400
HDFCCABB9FD3FD65
:86:50200081680884-TPT-HDFCCABB9FD3FD65-S R TRADING
:61:2603110311CR3785792,00NTRF000104469274//446927400
NB7IUSEXBYTNCI57
:86:50200060776129-TPT-KDM DYECHEM-KDM DYECHEM
:61:2603110311CR879525,00NTRFAXOMB07002054824//808015300
AXOMB07002054824
:86:NEFT CR-UTIB0001998-GOEL DYE CHEM INDUSTRIES-ROSSARI BIOTECH-AXOMB07002054824
:61:2603110311CR123900,00NTRF000107947184//794718400
NBEKIAAGET4OUJ5Z
:86:00362560004152-TPT-FT ARPITA-ARPITA ENTERPRISES
:61:2603110311CR237139,00NTRF2026031119677106//815884100
SBINR52026031119677106
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119677106
:61:2603110311CR561917,00NTRF2026031119677108//815885100
SBINR52026031119677108
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119677108
:61:2603110311CR237139,00NTRF2026031119677111//815884900
SBINR52026031119677111
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119677111
:61:2603110311CR561917,00NTRF2026031119677107//815939100
SBINR52026031119677107
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119677107
:61:2603110311CR237139,00NTRF2026031119677128//815939300
SBINR52026031119677128
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119677128
:61:2603110311CR598003,00NTRF2026031119677193//815940100
SBINR52026031119677193
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119677193
:61:2603110311CR276554,00NTRF2026031119678533//816924400
SBINR52026031119678533
:86:RTGS CR-SBIN0000TBU-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBINR52026031119678533
:61:2603110311CR112744,00NTRFSBIC300325545313//820754400
SBIC300325545313
:86:NEFT CR-SBIN0004266-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBIC300325545313
:61:2603110311CR120261,00NTRFSBIC300325545314//820738300
SBIC300325545314
:86:NEFT CR-SBIN0004266-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBIC300325545314
:61:2603110311CR26219,00NTRFSBIC300325541367//816375800
SBIC300325541367
:86:NEFT CR-SBIN0004266-E PAO  GST REFUNDS-ROSSARI BIOTECH LIMITED-SBIC300325541367
:61:2603110311CR4994,00NTRF1517338945//7508379600
1517338945
:86:A2AINT01 - C13479110326112747 -  - 50200037015140 - TRISIS VENTURES
:61:2603110311CR88028,00NTRF000238530784//3853078400
HDFC64BA6E3892E1
:86:50200074077964-TPT-HDFC64BA6E3892E1-BOMBAY MARKETING
:61:2603110311CR811250,00NTRF000111680444//1168044400
NB8GWM1J0ITYJ5T7
:86:50200068697837-TPT-ROSSARI-TECHNOPAINTS AND CHEMICALS LIMITED
:61:2603110311CR20650,00NTRFHSBCN07027419496//839022800
HSBCN07027419496
:86:NEFT CR-HSBC0400002-THERMO FISHER SCIENTIFIC INDIA PRIV-ROSSARI BIOTECH LIMITED-HSBCN07027419496
:61:2603110311CR28143,00NTRF000113044761//1304476100
NBJNMZRJYUYPK0V8
:86:50200045498720-TPT-NBJNMZRJYUYPK0V8-FINOZOL SPECIALITY CHEMICALS PVT LTD
:61:2603110311CR48675,00NTRFKVBLH00256920853//847894300
KVBLH00256920853
:86:NEFT CR-KVBL0002101-ROYALPLASTINDUSTRIES-ROSSARI BIOTECH LTD-KVBLH00256920853
:61:2603110311CR200000,00NCHK025866//19629700
025866
:86:CHQ DEP - CTS CLG2 - NEW TOWN BANK HOUSE: ARVIND INDUSTRIALS :STANDARD CHARTERED BANK
:61:2603110311CR200000,00NCHK025867//45846500
025867
:86:CHQ DEP - CTS CLG2 - NEW TOWN BANK HOUSE: ARVIND INDUSTRIALS :STANDARD CHARTERED BANK
:61:2603110311CR159949,00NTRFFDRLH26070297898//869220200
FDRLH26070297898
:86:NEFT CR-FDRL0001176-FLORAL COLOURS AND STATIONERY PRIV-ROSSARI BIOTECH LIMITED-FDRLH26070297898
:61:2603110311DR5229782,10NTRF2026031180286790//1
HDFCR52026031180286790
:86:RTGS DR-HSBC0400002-SUSPENSE A/C FACTORING-CBX INTERNET-HDFCR52026031180286790-SUSPENSE A/C FACTORI
:61:2603110311DR88634,60NTRF1515907129//8211634400
1515907129
:86:FT -  DAAJ HOTEL -  99913070000001 - DAAJ HOTELS AND RESORTS PRIVATE LIM
:61:2603110311CR270810,00NCHK003280//4480500
003280
:86:CHQ DEP - - CTS CLG2 - NAVRANGPURA EXTN: S M IMPEX :THE KALUPUR COMM.CO OP BANK LTD
:61:2603110311CR294906,00NTRFAXOMB07002093423//876529700
AXOMB07002093423
:86:NEFT CR-UTIB0001998-GOEL DYE CHEM INDUSTRIES-ROSSARI BIOTECH-AXOMB07002093423
:61:2603110311CR5600000,00NTRF2026031121616597//884577700
KKBKR22026031121616597
:86:RTGS CR-KKBK0000958-STAR OXALATE PRIVATE LIMITED-ROSSARI BIOTECH LIMITED-KKBKR22026031121616597
:61:2603110311CR200000,00NTRF2026031114273950//893719300
PUNBR52026031114273950
:86:RTGS CR-PUNB0660400-SIDDHI VINAYAK FEED PROP POOJA VERM-ROSSARI BIOTECH LTD-PUNBR52026031114273950
:61:2603110311DR1519510,00NTRF015671//4800
015671
:86:DD ISSUE  - HDFC BANK LT - BHARUCH-GUJA - 023359 - 002393509754 - DAKSHIN GUJARAT VIJ COMPANY LIMITED
:61:2603110311CR1156400,00NTRF1517544362//8766337900
1517544362
:86:FT- ROSSARI-50200031114622 - BELAMI FINE CHEMICALS PVT LTD - 
:61:2603110311CR918185,21NTRF2026031100048076//896261800
UTIBR72026031100048076
:86:RTGS CR-UTIB0000108-AVENUE SUPERMARTS LIMITED-ROSSARI BIOTECH LIMITED-UTIBR72026031100048076
:61:2603110311CR74640,00NTRFN070260156792003//897564400
N070260156792003
:86:NEFT CR-DNSB0000005-SRISH CHEM PRIVATE LIMITED-ROSSARI BIOTECH LIMITED-N070260156792003
:61:2603110311CR13594,00NTRFCBINH26070277221//890259100
CBINH26070277221
:86:NEFT CR-CBIN0281196-SHREEJI CONNING WORKS-ROSSARI BIOTECH LIMITED-CBINH26070277221
:61:2603110311CR306000,00NTRF2026031100244450//904976200
BKIDR52026031100244450
:86:RTGS CR-BKID0006956-JUNEJA AGRO FARMS-ROSSARI BIOTECH LTD-BKIDR52026031100244450
:61:2603110311CR77278,00NTRFCITIN26634911878//895314800
CITIN26634911878
:86:NEFT CR-CITI0100000-D DECOR EXPORTS PL-ROSSARI BIOTECH  LIMITED-CITIN26634911878
:61:2603110311CR2704108,20NTRF2026031114984185//909853800
ICICR22026031114984185
:86:RTGS CR-ICIC0099999-WELSPUN LIVING LIMITED-ROSSARI BIOTECH LIMITED-ICICR22026031114984185
:61:2603110311CR1081143,00NTRFIN42607052254966//912740400
IN42607052254966
:86:NEFT CR-ICIC0SF0002-IFB INDUSTRIES LIMITED-BANGALORE A.C-ROSSARIBIOTECHLTD-IN42607052254966
:61:2603110311CR2151816,00NTRF603116242651//9347471800
603116242651
:86:AAISWARYA DYEI-ROSSARI
:61:2603110311CR13273438,13NTRF2026031135351341//930942700
HSBCR22026031135351341
:86:RTGS CR-HSBC0400002-GODREJ CONSUMER PRODUCTS LIMITED-ROSSARI BIOTECH LIMITED-HSBCR22026031135351341
:61:2603110311CR371536,87NTRF2026031114987515//933934600
ICICR22026031114987515
:86:RTGS CR-ICIC0099999-IFB INDUSTRIES LIMITED-ROSSARI BIOTECH LTD-ICICR22026031114987515
:61:2603110311CR1582931,00NTRF2026031114987815//937332400
ICICR22026031114987815
:86:RTGS CR-ICIC0099999-IFB INDUSTRIES LIMITED-ROSSARI BIOTECH LTD-ICICR22026031114987815
:61:2603110311CR855653,40NTRF2026031100051906//940324300
UTIBR72026031100051906
:86:RTGS CR-UTIB0001394-WELSPUN HOME SOLUTIONS LIMITED-ROSSARI BIOTECH LIMITED-UTIBR72026031100051906
:61:2603110311CR47200,00NTRF1518063228//9775554300
1518063228
:86:A2AINT01 -  - FALSE - 59206400000001 - TECHNO ACTIVEWEAR PRIVATE LIMITED
:61:2603110311CR1831931,00NTRFCITIN26634978473//933437200
CITIN26634978473
:86:NEFT CR-CITI0100000-HEMANI INDUSTRIES LIMITED-UNIT III-ROSSARI BOITECH LTD-CITIN26634978473
:61:2603110311CR288855,00NTRF2026031121619194//968267100
KKBKR22026031121619194
:86:RTGS CR-KKBK0000958-ISCON BALAJI FOODS PRIVATE LIMIT-ROSSARI BIOTECH LIMITED-KKBKR22026031121619194
:61:2603110311CR22162,00NTRF1517521306//439834600
1517521306
:86:FT- ROSSARI BIOTECH LIMI-57500000683532 - GRASIM INDUSTRIES LTDGRASIM PREMIUM
:61:2603110311CR128605,32NTRF603116171387//524435700
603116171387
:86:RK WORLDINFOCO-172722
:61:2603110311DR236,00NMSC240BC10260700042//2
240BC10260700042
:86:COMM ON DIRECT PAYMENT OF IMP BILL
:61:2603110311CR255000,00NTRF2026031100581646//975342100
ICICR42026031100581646
:86:RTGS CR-ICIC0000011-INGENIOUS FORMULATIONS PRIVATE LIMI-ROSSARIBIOTECHLTD-ICICR42026031100581646
:61:2603110311CR3216936,00NTRFIN22607035704472//961153400
IN22607035704472
:86:NEFT CR-ICIC0001028-KRISHNA ANTIOXIDANTS PVT LTD-ROSSARIBIOTECHLIMITED-IN22607035704472
:61:2603110311CR2684500,00NTRFIN22607035704466//961153000
IN22607035704466
:86:NEFT CR-ICIC0001028-KRISHNA ANTIOXIDANTS PVT LTD-ROSSARIBIOTECHLIMITED-IN22607035704466
:61:2603110311CR31860,00NTRF190656857315//920470460
607034528936652
:86:UPI-JAGRITIENTERPRISES-8369366930@UPI-TMSB0000003-190656857315-BILL
:61:2603110311DR519200,00NRTI000098//36158
000098
:86:CHQ DEP RET- ADVICE NOT RECEIVED
:61:2603110311CR314640,00NTRF000130466912//3046691200
NBBAA7GIODYHPU1B
:86:50200073206671-TPT-ADV OF PO 145-MBW ENTERPRISES
:61:2603110311CR8842,00NTRFINDBH11036125098//989540500
INDBH11036125098
:86:NEFT CR-INDB0000006-WELSPUN SPECIALTY SOLUTIONS LIMITED-ROSSARI BIOTECH LIMITED-INDBH11036125098
:61:2603110311CR324994173,30NTRF2026031135357128//997251500
HSBCR22026031135357128
:86:RTGS CR-HSBC0400002-HSBC GTRF FUNDS TRANSFER ACCOUNT-ROSSARI BIOTECH LIMITED-HSBCR22026031135357128
:61:2603110311DR236,00NMSC240FT01260700254//2
240FT01260700254
:86:FCY OUTWARD REMITTANCE COMM
:61:2603110311CR60000,00NTRF1517562427//2906002200
1517562427
:86:FT- DR ROSSARI BIOTECH L-99992712199927 - SUCHE INCORPORATION - 
:62F:C260311INR338133080,76
-}`;

// ── Entry Point ────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const isTestParse = args.includes("--test-parse");
  const isDbTest = args.includes("--db-test");

  if (isTestParse) {
    // ── Test Parse Mode: parse embedded sample, print table, NO Gmail, NO DB ──
    log.info("=== TEST PARSE MODE (no Gmail, no DB) ===");
    const records = parseMT940(SAMPLE_MT940);
    log.info(`\nParsed ${records.length} transactions:\n`);
    console.table(
      records.map((r, idx) => ({
        "#": idx + 1,
        Date: r.value_date,
        Type: r.transaction_type,
        Amount: r.amount,
        bank_ref_number: r.bank_ref_number,
        description: r.additional_description.substring(0, 60) + (r.additional_description.length > 60 ? "…" : ""),
      }))
    );
    process.exit(0);
  }

  if (isDbTest) {
    // ── DB Test Mode: parse embedded sample, write to real DB ────────────────
    log.info("=== DB TEST MODE (parsing sample MT940 → writing to DB) ===");
    const records = parseMT940(SAMPLE_MT940);
    log.info(`Parsed ${records.length} transactions. Loading to DB…`);
    const { inserted, skipped } = await loadToDB(records);
    log.info(`Done — inserted: ${inserted}, skipped (duplicate): ${skipped}`);
    await pool.end();
    process.exit(0);
  }

  // ── Full Gmail Run ─────────────────────────────────────────────────────────
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) {
    log.error("GMAIL_USER and GMAIL_APP_PASSWORD must be set in .env");
    await sendMail(false, "GMAIL_USER and GMAIL_APP_PASSWORD must be set in .env");
    process.exit(1);
  }

  log.info("=== MT940 Gmail Fetcher Starting ===");
  log.info(`Gmail account : ${GMAIL_USER}`);
  log.info(`MT940 sender  : ${MT940_SENDER}`);
  log.info(`Subject filter: "${MT940_SUBJECT_FILTER}"`);
  log.info(`Processed dir : "${PROCESSED_FOLDER}"`);

  try {
    const result = await fetchFromGmail();
    log.info(
      `=== Run complete — emails processed: ${result.emails}, ` +
      `inserted: ${result.inserted}, skipped: ${result.skipped} ===`
    );
    await sendMail(true);
  } catch (err) {
    log.error("Fatal error:", err.message);
    await sendMail(false);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
