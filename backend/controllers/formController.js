const db = require("../db");
const mapExternalPayloadToSchema = require("../utils/dataMapper");
const { triggerCloudFlow } = require("../utils/cloudFlowTrigger");
const crypto = require("crypto");
const mailSender = require("../utils/mailSender");

exports.submitForm = async (req, res) => {
  try {
    // Use the mapper to handle different input formats
    let { userEmail, invoiceType, customerName, formData } =
      mapExternalPayloadToSchema(req.body, req.user.email);

    // Flag single-record priority
    formData.isSingleRecordMode = !!req.body.isSingleRecordMode;

    // --- ENRICH BANK DETAILS (GL CODE Lookup) ---
    // Requirement: "while submitting the form save the gl_code too , take this data from the master_bank_accounts table"
    if (formData.bankAccount) {
      // Check if the provided bankAccount matches a GL Code
      let bankResult = await db.query(
        `SELECT gl_code, bank_name FROM rossari.master_bank_accounts WHERE gl_code = $1`,
        [formData.bankAccount]
      );

      // If not found by GL Code, try by Bank Name (fallback)
      if (bankResult.rows.length === 0) {
        bankResult = await db.query(
          `SELECT gl_code, bank_name FROM rossari.master_bank_accounts WHERE bank_name = $1`,
          [formData.bankAccount]
        );
      }

      // If found, enrich the formData
      if (bankResult.rows.length > 0) {
        formData.glCode = bankResult.rows[0].gl_code;
        formData.bankName = bankResult.rows[0].bank_name;
        // Ensure the main field uses the GL Code as standard
        formData.bankAccount = bankResult.rows[0].gl_code;
      }
    }

    // --- VALIDATION START ---
    if (formData.paymentDetails && Array.isArray(formData.paymentDetails)) {
      for (const p of formData.paymentDetails) {
        const ref = p.bankReferenceNumber;
        if (!ref) continue;

        const isCheque = /^\d{6,9}$/.test(ref);
        const isUTR = /^[a-zA-Z0-9]{12,22}$/.test(ref);

        if (!isCheque && !isUTR) {
          return res.status(400).json({
            error: `Invalid Bank Reference '${ref}'. Must be 6-9 digits (Cheque) or 12-22 alphanumeric characters (UTR).`
          });
        }
      }
    }
    // --- VALIDATION END ---

    // --- DUPLICATE CHECK START ---

    // 1. Check for Duplicate UTRs (Bank Reference Numbers) for this user
    const newUTRs = (formData.paymentDetails || [])
      .map((p) => p.bankReferenceNumber)
      .filter(Boolean); // Remove empty/null

    // Filter UTRs to check:
    // Ignore 6-9 digit numeric UTRs (Cheque/DD are exempt from duplicate check).
    // Check everything else (likely UTRs/NEFT - duplicates not allowed).
    const utrsToCheck = newUTRs.filter((ref) => !/^\d{6,9}$/.test(ref));

    if (utrsToCheck.length > 0) {
      // Query to find if any of these UTRs exist in previous submissions for this user
      // We look into the JSONB array 'paymentDetails'
      const utrQuery = `
        SELECT pd->>'bankReferenceNumber' as ref
        FROM rossari.submissions,
        jsonb_array_elements(form_data->'paymentDetails') pd
        WHERE user_email = $1
        AND pd->>'bankReferenceNumber' = ANY($2)
      `;

      const utrCheck = await db.query(utrQuery, [userEmail, utrsToCheck]);

      if (utrCheck.rows.length > 0) {
        const duplicates = [...new Set(utrCheck.rows.map((r) => r.ref))].join(
          ", "
        );
        return res.status(400).json({
          error: `Duplicate Bank Reference (UTR) found: ${duplicates}. You have already submitted these.`,
        });
      }
    }

    // --- UTR MATCHING IN MT940 ---
    // Extract the bank reference number (UTR) from the first payment detail
    const utr = (formData.paymentDetails && formData.paymentDetails.length > 0)
      ? formData.paymentDetails[0].bankReferenceNumber
      : null;

    let utrNotFound = true;
    if (utr) {
      // Check if this UTR already exists in our recorded mt940 table
      const mt940Check = await db.query(
        `SELECT 1 FROM rossari.mt940 WHERE bank_ref_number = $1 LIMIT 1`,
        [utr]
      );
      if (mt940Check.rows.length > 0) {
        utrNotFound = false;
      }
    }

    // --- BUILD DESKTOP FLOW SPECIFIC FORMAT FOR ADVANCE/OUTSTANDING ---
    if (invoiceType === "Advance payment" || invoiceType === "Bill payment for outstanding invoice not specific") {
      let entityName = "";
      let divisionName = "";

      if (formData.entityCode) {
        const entRes = await db.query(`SELECT name FROM rossari.master_entities WHERE code = $1`, [formData.entityCode]);
        if (entRes.rows.length > 0) entityName = entRes.rows[0].name;
      }

      if (formData.divisionCode) {
        const divRes = await db.query(`SELECT name FROM rossari.master_divisions WHERE code = $1 AND entity_code = $2`, [formData.divisionCode, formData.entityCode]);
        if (divRes.rows.length > 0) divisionName = divRes.rows[0].name;
      }

      const unifiedTableId = "ta_" + crypto.randomUUID().replace(/-/g, "");
      const nowString = new Date().toISOString();
      const unifiedRowId = "ro_" + unifiedTableId + "_" + crypto.randomUUID().replace(/-/g, "");

      // Completely replace formData with the new structure
      formData = {
        "_id": unifiedRowId,
        "create_by": req.user.email,
        "case_invoice": invoiceType,
        "customer_name": customerName,
        "business_unit": (formData.entityCode || "") + (entityName ? ` - ${entityName}` : ""),
        "division_code": (formData.divisionCode || "") + (divisionName ? ` - ${divisionName}` : ""),
        "case": formData.caseType || "",
        "bank_acc_no": formData.bankName || formData.bankAccount || "",
        "credit_control_area": formData.creditControlArea || "",
        "profit_center": formData.profitCenter || "",
        "remark": formData.remark || "",
        "customer_code ": formData.customerCode || "",
        "tableId": unifiedTableId,
        "submit_id": "", // Will be updated to match the database ref_id
        "type": "row",
        "entityCode": formData.entityCode,
        "divisionCode": formData.divisionCode,
        "paymentDetails": formData.paymentDetails,
        "invoiceDetails": formData.invoiceDetails,
        "createdAt": nowString,
        "updatedAt": nowString,
        "Payment Item": (formData.paymentDetails || []).map(p => ({
          "_id": "ro_ta_payment_item_" + crypto.randomUUID().replace(/-/g, ""),
          "primaryDisplay": p.bankReferenceNumber,
          "Description": p.bankReferenceNumber,
          "Price": p.amount,
          "date": p.paymentDate
        }))
      };
    } else if (invoiceType === "Bill payment for specific invoice") {
      let entityName = "";
      let divisionName = "";

      if (formData.entityCode) {
        const entRes = await db.query(`SELECT name FROM rossari.master_entities WHERE code = $1`, [formData.entityCode]);
        if (entRes.rows.length > 0) entityName = entRes.rows[0].name;
      }

      if (formData.divisionCode) {
        const divRes = await db.query(`SELECT name FROM rossari.master_divisions WHERE code = $1 AND entity_code = $2`, [formData.divisionCode, formData.entityCode]);
        if (divRes.rows.length > 0) divisionName = divRes.rows[0].name;
      }

      const unifiedTableId = "ta_" + crypto.randomUUID().replace(/-/g, "");
      const nowString = new Date().toISOString();
      const unifiedRowId = "ro_" + unifiedTableId + "_" + crypto.randomUUID().replace(/-/g, "");

      // Completely replace formData with the new structure for specific invoices
      formData = {
        "_id": unifiedRowId,
        "create_by": req.user.email,
        "case_invoice": invoiceType,
        "customer_name": customerName,
        "customer_code ": formData.customerCode || "",
        "business_unit": (formData.entityCode || "") + (entityName ? ` - ${entityName}` : ""),
        "division_code": (formData.divisionCode || "") + (divisionName ? ` - ${divisionName}` : ""),
        "remark": formData.remark || "",
        "case": formData.caseType || "",
        "bank_acc_no": formData.bankName || formData.bankAccount || "",
        "credit_control_area": formData.creditControlArea || "",
        "profit_center": formData.profitCenter || "",
        "submit_id": "", // Will be updated to match the database ref_id
        "type": "row",
        "entityCode": formData.entityCode,
        "divisionCode": formData.divisionCode,
        "paymentDetails": formData.paymentDetails,
        "invoiceDetails": formData.invoiceDetails,
        "createdAt": nowString,
        "updatedAt": nowString,
        "Payment Item": (formData.paymentDetails || []).map(p => ({
          "_id": "ro_ta_pay_" + crypto.randomUUID().replace(/-/g, ""),
          "primaryDisplay": p.bankReferenceNumber,
          "Description": p.bankReferenceNumber,
          "Price": p.amount,
          "date": p.paymentDate
        })),
        "invoice item": (formData.invoiceDetails || []).map(i => ({
          "_id": "ro_ta_inv_" + crypto.randomUUID().replace(/-/g, ""),
          "primaryDisplay": i.invoiceNumber,
          "Invoice Number": i.invoiceNumber,
          "Payment Type": i.invoiceAmountPaid === i.invoiceAmount ? "Total Amount" : "Partial Amount",
          "TDS": i.tdsAmount ? String(i.tdsAmount) : "NA"
        }))
      };
    }

    // --- STEP 1: INSERT INTO SUBMISSIONS (MASTER TABLE) ---
    const result = await db.query(
      `INSERT INTO rossari.submissions (user_email, invoice_type, customer_name, form_data, utr_not_found) 
       VALUES ($1, $2, $3, $4, $5) 
       RETURNING id, ref_id, submitted_at`,
      [
        userEmail,
        invoiceType,
        customerName,
        JSON.stringify(formData),
        utrNotFound,
      ]
    );

    const row = result.rows[0];
    const formRefId = row.ref_id;

    // Update the submit_id inside the JSON with the generated DB formRefId
    if (formData.hasOwnProperty('submit_id')) {
      formData.submit_id = formRefId;
      await db.query(
        `UPDATE rossari.submissions SET form_data = $1 WHERE id = $2`,
        [JSON.stringify(formData), row.id]
      );
    }

    // --- STEP 2: INSERT INTO QUEUED_DATA ---
    // Per the updated requirement: Always insert into queue. 
    // If UTR is found -> 'PENDING'
    // If UTR not found -> 'WAITING_UTR'
    const queueStatus = utrNotFound ? 'WAITING_UTR' : 'PENDING';

    if (formData.isSingleRecordMode) {
      const client = await db.pool.connect();
      try {
        await client.query('BEGIN');
        const existingQueue = await client.query(`SELECT ref_id FROM rossari.queued_data FOR UPDATE`);
        await client.query(`DELETE FROM rossari.queued_data`);
        await client.query(`INSERT INTO rossari.queued_data (ref_id) VALUES ($1)`, [formRefId]);
        for (const r of existingQueue.rows) {
          await client.query(`INSERT INTO rossari.queued_data (ref_id) VALUES ($1) ON CONFLICT DO NOTHING`, [r.ref_id]);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    } else {
      await db.query(
        `INSERT INTO rossari.queued_data (ref_id) VALUES ($1)`,
        [formRefId]
      );
    }

    // --- STEP 3: TRIGGER CLOUD FLOW ---
    const queueData = {
      ref_id: formRefId,
      status: queueStatus,
    };
    triggerCloudFlow(queueData).catch(err =>
      console.error('Cloud Flow trigger error:', err)
    );

    // --- STEP 4: SEND CONFIRMATION EMAIL (fire-and-forget) ---
    try {
      // Calculate total invoice/payment amount
      const paymentItems = formData.paymentDetails || formData["Payment Item"] || [];
      const totalAmount = paymentItems.reduce((sum, p) => sum + (Number(p.amount || p.Price) || 0), 0);
      const firstUTR = paymentItems.length > 0
        ? (paymentItems[0].bankReferenceNumber || paymentItems[0].primaryDisplay || "")
        : "";

      const companyName = formData.business_unit || "";
      const customerCode = (formData["customer_code "] || formData.customer_code || "").trim();
      const customerNameVal = formData.customer_name || "";

      let emailSubject = `Inovice vs Payment Linking Form Submission Success - ${formRefId}`;
      let emailBody;

      if (invoiceType === "Bill payment for specific invoice") {
        // Specific case template (no customer code/name)
        emailBody = `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
            <h2 style="color:#1a56db;margin-bottom:4px;">New Invoice vs Payment Linking</h2>
            <p style="color:#374151;margin-top:0;">New Invoice vs Payment linking data has been submitted successfully and added into queue.</p>
            <hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0;" />
            <h3 style="color:#111827;margin-bottom:12px;">Form Details</h3>
            <table style="width:100%;border-collapse:collapse;">
              <tr><td style="padding:6px 0;color:#6b7280;width:45%;">Form Id</td><td style="padding:6px 0;font-weight:600;color:#111827;">${formRefId}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Company Name</td><td style="padding:6px 0;font-weight:600;color:#111827;">${companyName}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Invoice Amount</td><td style="padding:6px 0;font-weight:600;color:#111827;">${totalAmount}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">UTR Number</td><td style="padding:6px 0;font-weight:600;color:#111827;">${firstUTR}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Case Invoice</td><td style="padding:6px 0;font-weight:600;color:#111827;">${invoiceType}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Submitted by</td><td style="padding:6px 0;font-weight:600;color:#111827;">${userEmail}</td></tr>
            </table>
          </div>
          <h4>This is a system generated email. Kindly please do not reply on this email.</h4>
        `;
      } else {
        // Advance / Non-specific case template (includes customer code and name)
        emailBody = `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;border:1px solid #e0e0e0;border-radius:8px;">
            <h2 style="color:#1a56db;margin-bottom:4px;">New Invoice vs Payment Linking</h2>
            <p style="color:#374151;margin-top:0;">New Invoice vs Payment linking data has been submitted successfully and added into queue.</p>
            <hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0;" />
            <h3 style="color:#111827;margin-bottom:12px;">Form Details</h3>
            <table style="width:100%;border-collapse:collapse;">
              <tr><td style="padding:6px 0;color:#6b7280;width:45%;">Form Id</td><td style="padding:6px 0;font-weight:600;color:#111827;">${formRefId}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Company Name</td><td style="padding:6px 0;font-weight:600;color:#111827;">${companyName}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Customer Code</td><td style="padding:6px 0;font-weight:600;color:#111827;">${customerCode}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Customer Name</td><td style="padding:6px 0;font-weight:600;color:#111827;">${customerNameVal}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Invoice Amount</td><td style="padding:6px 0;font-weight:600;color:#111827;">${totalAmount}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">UTR Number</td><td style="padding:6px 0;font-weight:600;color:#111827;">${firstUTR}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Case Invoice</td><td style="padding:6px 0;font-weight:600;color:#111827;">${invoiceType}</td></tr>
              <tr><td style="padding:6px 0;color:#6b7280;">Submitted by</td><td style="padding:6px 0;font-weight:600;color:#111827;">${userEmail}</td></tr>
            </table>
          </div>
          <h4>This is a system generated email. Kindly please do not reply on this email.</h4>
        `;
      }

      mailSender(
        [{ email: userEmail }],
        "Invoice Submission Confirmation",
        emailBody,
        emailSubject
      ).catch(err => console.error('Email send error:', err));
    } catch (mailErr) {
      console.error('Email build error:', mailErr);
    }

    res.json({
      id: formRefId,
      internalId: row.id,
      submittedAt: row.submitted_at,
      status: queueStatus,
      utrNotFound: utrNotFound,
    });
  } catch (err) {
    console.error("Submission Error:", err);
    res.status(500).json({ error: "Failed to submit form" });
  }
};

exports.getForms = async (req, res) => {
  try {
    let query = `
      SELECT 
        s.id, 
        s.ref_id, 
        s.user_email, 
        s.invoice_type, 
        s.customer_name, 
        s.form_data, 
        s.submitted_at, 
        s.status, 
        s.document_number, 
        s.utr_not_found,
        CASE 
          WHEN s.status = 'PENDING' THEN (
            SELECT COUNT(*) + 1
            FROM rossari.queued_data qd
            JOIN rossari.submissions s2 ON s2.ref_id = qd.ref_id
            WHERE s2.status = 'PENDING'
            AND (
              -- higher priority (single record) always ahead
              (COALESCE((s2.form_data->>'isSingleRecordMode')::boolean, false)::int >
               COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)::int)
              OR (
                COALESCE((s2.form_data->>'isSingleRecordMode')::boolean, false) =
                COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)
                AND (
                  (COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false) = TRUE
                    AND s2.submitted_at > s.submitted_at) -- priority: newest first
                  OR
                  (COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false) = FALSE
                    AND s2.submitted_at < s.submitted_at) -- normal: oldest first
                )
              )
            )
          )
          ELSE NULL
        END AS queue_position
      FROM rossari.submissions s`;
    const params = [];

    // If not admin, filter by user email
    if (req.user.role !== "ADMIN") {
      query += ` WHERE user_email = $1`;
      params.push(req.user.email);
    }

    query += ` ORDER BY submitted_at DESC`;

    const result = await db.query(query, params);

    const forms = result.rows.map((row) => {
      const derivedStatus =
        row.document_number && (!row.status || row.status === "SUBMITTED")
          ? "PROCESSED"
          : row.status || "SUBMITTED";
      const derivedUtrNotFound =
        derivedStatus === "PROCESSED" || row.document_number
          ? false
          : row.utr_not_found;

      return {
        id: row.ref_id, // Frontend expects string ID
        submittedAt: row.submitted_at,
        status: derivedStatus,
        documentNumber: row.document_number,
        utrNotFound: derivedUtrNotFound,
        queuePosition: row.queue_position,
        invoiceType: row.invoice_type,
        customerName: row.customer_name,
        userEmail: row.user_email,
        // Spread the rest of the stored JSON data
        ...row.form_data,
        // Ensure specific fields required by frontend type definition are present if missing in JSON
        customerCode: row.form_data.customerCode || row.form_data["customer_code "],
        entityCode: row.form_data.entityCode,
        bankAccount: row.form_data.bankAccount || row.form_data.bank_acc_no,
        divisionCode: row.form_data.divisionCode,
        caseType: row.form_data.caseType || row.form_data.case,
        creditControlArea: row.form_data.creditControlArea || row.form_data.credit_control_area,
        profitCenter: row.form_data.profitCenter || row.form_data.profit_center,
        remark: row.form_data.remark,
        isSingleRecordMode: row.form_data.isSingleRecordMode || false,
        // Access enriched fields
        glCode: row.form_data.glCode,
        bankName: row.form_data.bankName,

        // Bridge the custom desktop JSON into generic UI lists
        paymentDetails: row.form_data.paymentDetails || (row.form_data["Payment Item"] || []).map(p => ({
          id: p._id || crypto.randomUUID(),
          bankReferenceNumber: p.primaryDisplay,
          amount: p.Price,
          paymentDate: p.date
        })),
        invoiceDetails: row.form_data.invoiceDetails || (row.form_data["invoice item"] || []).map(i => ({
          id: i._id || crypto.randomUUID(),
          invoiceNumber: i["Invoice Number"],
          invoiceAmountPaid: null, // Custom frontend parse, not strictly saved here in scalar 
          invoiceAmount: null,
        })),
      };
    });

    res.json(forms);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch forms" });
  }
};
