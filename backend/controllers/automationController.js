const db = require("../db");

/**
 * GET /api/automation/queue
 * Returns all PENDING records from queued_data, joined with submissions for full data.
 * Used by Power Automate Cloud Flow to fetch what to process.
 */
exports.getQueue = async (req, res) => {
    try {
        const result = await db.query(`
      SELECT 
        qd.ref_id,
        s.status,
        s.user_email,
        s.invoice_type,
        s.customer_name,
        s.form_data,
        s.submitted_at
      FROM rossari.queued_data qd
      JOIN rossari.submissions s ON s.ref_id = qd.ref_id
      WHERE s.status = 'PENDING'
      ORDER BY s.submitted_at ASC
    `);

        res.json({
            count: result.rows.length,
            records: result.rows,
        });
    } catch (err) {
        console.error("Get Queue Error:", err);
        res.status(500).json({ error: "Failed to fetch queue" });
    }
};

/**
 * POST /api/automation/trigger
 * Body: { ref_id? }
 * If ref_id provided → mark that specific record as PROCESSING
 * If no ref_id → pick the oldest PENDING record (FIFO) and mark as PROCESSING
 * Returns the record(s) being processed.
 */
exports.triggerProcessing = async (req, res) => {
    try {
        const { ref_id } = req.body;
        let targetQueue;

        if (ref_id) {
            // Single record mode: find by ref_id
            targetQueue = await db.query(
                `SELECT qd.ref_id, s.form_data
         FROM rossari.queued_data qd
         JOIN rossari.submissions s ON s.ref_id = qd.ref_id
         WHERE qd.ref_id = $1 AND s.status = 'PENDING'`,
                [ref_id]
            );

            if (targetQueue.rows.length === 0) {
                return res.status(404).json({
                    error: `No PENDING queue record found for ref_id: ${ref_id}`,
                });
            }
        } else {
            // Batch mode: pick oldest PENDING (FIFO)
            targetQueue = await db.query(
                `SELECT qd.ref_id, s.form_data
                 FROM rossari.queued_data qd
                 JOIN rossari.submissions s ON s.ref_id = qd.ref_id
                 WHERE s.status = 'PENDING'
                 ORDER BY 
                   COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false) DESC,
                   CASE 
                     WHEN COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)
                       THEN s.submitted_at DESC  -- priority: newest first
                     ELSE s.submitted_at ASC     -- normal: oldest first
                   END
                 LIMIT 1`
            );

            if (targetQueue.rows.length === 0) {
                return res.json({ message: "No pending records in queue", records: [] });
            }
        }

        const refIds = targetQueue.rows.map((r) => r.ref_id);

        // Mark as PROCESSING
        await db.query(
            `UPDATE rossari.submissions 
       SET status = 'PROCESSING'
       WHERE ref_id = ANY($1)`,
            [refIds]
        );

        res.json({
            message: "Processing started",
            records: targetQueue.rows,
        });
    } catch (err) {
        console.error("Trigger Processing Error:", err);
        res.status(500).json({ error: "Failed to trigger processing" });
    }
};

/**
 * POST /api/automation/complete
 * Body: { ref_id, status: 'PROCESSED'|'FAILED', document_number? }
 * Called by Cloud Flow after SAP desktop flow completes.
 * Updates submissions.status and document_number, then removes from queue.
 */
exports.completeProcessing = async (req, res) => {
    try {
        // Accept both snake_case and camelCase — PAD sends camelCase by convention
        const ref_id         = req.body.ref_id         || req.body.refId;
        const document_number = req.body.document_number || req.body.documentNumber || null;
        const failure_reason  = req.body.failure_reason  || req.body.failureReason  || null;
        const status          = req.body.status;

        if (!ref_id) {
            return res.status(400).json({ error: "ref_id (or refId) is required" });
        }

        // Auto-infer status when not provided:
        //   document_number present  → PROCESSED
        //   failure_reason present   → FAILED
        let finalStatus = status;
        if (!finalStatus && document_number) finalStatus = "PROCESSED";
        if (!finalStatus && failure_reason)  finalStatus = "FAILED";

        if (!finalStatus) {
            return res.status(400).json({
                error: "Provide status, documentNumber (for success), or failureReason (for failure)"
            });
        }

        if (!["PROCESSED", "FAILED"].includes(finalStatus)) {
            return res.status(400).json({ error: "status must be 'PROCESSED' or 'FAILED'" });
        }

        // Compute flags in JS — avoids PostgreSQL 42P08 type conflict when reusing $1
        const clearUtrFlag = finalStatus === "PROCESSED" || document_number !== null;

        const updateResult = await db.query(
            `UPDATE rossari.submissions
             SET status          = $1,
                 document_number = $2,
                 failure_reason  = $5,
                 utr_not_found   = CASE WHEN $4 THEN FALSE ELSE utr_not_found END
             WHERE ref_id = $3
             RETURNING id, ref_id, status, document_number, failure_reason`,
            [finalStatus, document_number, ref_id, clearUtrFlag, failure_reason]
        );

        if (updateResult.rows.length === 0) {
            return res.status(404).json({ error: `Submission not found: ${ref_id}` });
        }

        const submission = updateResult.rows[0];

        // Remove from queued_data — record is complete (success or failure)
        await db.query(`DELETE FROM rossari.queued_data WHERE ref_id = $1`, [ref_id]);

        console.log(
            `[COMPLETE] ref_id=${ref_id} | status=${finalStatus}` +
            (document_number  ? ` | doc=${document_number}`      : "") +
            (failure_reason   ? ` | reason=${failure_reason}`    : "")
        );

        res.json({
            message       : `Record ${ref_id} marked as ${finalStatus}`,
            ref_id        : submission.ref_id,
            status        : submission.status,
            document_number: submission.document_number,
            failure_reason : submission.failure_reason,
        });
    } catch (err) {
        console.error("Complete Processing Error:", err);
        res.status(500).json({ error: "Failed to complete processing" });
    }
};

/**
 * GET /api/forms/status/:ref_id
 * Returns current status of a submission including queue position.
 * Used by frontend for polling status updates.
 */
exports.getStatus = async (req, res) => {
    try {
        const { ref_id } = req.params;

        // Get submission details
        const submissionResult = await db.query(
            `SELECT id, ref_id, status, document_number, failure_reason, submitted_at, utr_not_found, form_data
             FROM rossari.submissions
             WHERE ref_id = $1`,
            [ref_id]
        );

        if (submissionResult.rows.length === 0) {
            return res.status(404).json({ error: `Submission not found: ${ref_id}` });
        }

        const submission = submissionResult.rows[0];
        const submissionFormData =
            typeof submission.form_data === "string"
                ? JSON.parse(submission.form_data)
                : submission.form_data || {};
        const derivedStatus =
            submission.document_number && (!submission.status || submission.status === "SUBMITTED")
                ? "PROCESSED"
                : submission.status || "SUBMITTED";
        const derivedUtrNotFound =
            derivedStatus === "PROCESSED" || submission.document_number
                ? false
                : submission.utr_not_found;
        let queuePosition = null;

        // Calculate queue position
        const queueCheck = await db.query(
            `SELECT qd.ref_id FROM rossari.queued_data qd
             JOIN rossari.submissions s ON s.ref_id = qd.ref_id
             WHERE qd.ref_id = $1 AND s.status = 'PENDING'`,
            [ref_id]
        );

        if (queueCheck.rows.length > 0) {
            const priority = submissionFormData.isSingleRecordMode ? 1 : 0;
            const posResult = await db.query(
                `SELECT COUNT(*) AS position
                 FROM rossari.queued_data qd
                 JOIN rossari.submissions s ON s.ref_id = qd.ref_id
                 WHERE s.status = 'PENDING'
                 AND (
                   (COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)::int > $2)
                   OR (
                     COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)::int = $2
                     AND (
                       ($2 = 1 AND s.submitted_at > $1)
                       OR ($2 = 0 AND s.submitted_at < $1)
                     )
                   )
                 )`,
                [submission.submitted_at, priority]
            );
            queuePosition = (parseInt(posResult.rows[0].position) || 0) + 1;
        }

        res.json({
            ref_id        : submission.ref_id,
            status        : derivedStatus,
            document_number: submission.document_number,
            failure_reason : submission.failure_reason || null,
            submitted_at  : submission.submitted_at,
            utr_not_found : derivedUtrNotFound,
            queue_position: queuePosition,
        });
    } catch (err) {
        console.error("Get Status Error:", err);
        res.status(500).json({ error: "Failed to fetch status" });
    }
};

/**
 * POST /api/forms/status/bulk
 * Body: { refIds: string[] }
 * Returns status + queue position for multiple records in a single call (used for polling on UI).
 */
exports.getBulkStatus = async (req, res) => {
    try {
        const { refIds } = req.body;

        if (!Array.isArray(refIds) || refIds.length === 0) {
            return res.status(400).json({ error: "refIds array is required" });
        }

        const result = await db.query(
            `SELECT ref_id, status, document_number, failure_reason, submitted_at, utr_not_found, form_data
             FROM rossari.submissions
             WHERE ref_id = ANY($1)`,
            [refIds]
        );

        const enriched = await Promise.all(
            result.rows.map(async (row) => {
                const formData =
                    typeof row.form_data === "string"
                        ? JSON.parse(row.form_data)
                        : row.form_data || {};

                let queuePosition = null;
                if (row.status === "PENDING") {
                    const priority = formData.isSingleRecordMode ? 1 : 0;
                    const posResult = await db.query(
                        `SELECT COUNT(*) AS position
                         FROM rossari.queued_data qd
                         JOIN rossari.submissions s ON s.ref_id = qd.ref_id
                         WHERE s.status = 'PENDING'
                         AND (
                           (COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)::int > $2)
                           OR (
                             COALESCE((s.form_data->>'isSingleRecordMode')::boolean, false)::int = $2
                             AND (
                               ($2 = 1 AND s.submitted_at > $1)
                               OR ($2 = 0 AND s.submitted_at < $1)
                             )
                           )
                         )`,
                        [row.submitted_at, priority]
                    );
                    queuePosition = (parseInt(posResult.rows[0].position) || 0) + 1;
                }

                const derivedStatus =
                    row.document_number && (!row.status || row.status === "SUBMITTED")
                        ? "PROCESSED"
                        : row.status || "SUBMITTED";
                const derivedUtrNotFound =
                    derivedStatus === "PROCESSED" || row.document_number
                        ? false
                        : row.utr_not_found;

                return {
                    ref_id         : row.ref_id,
                    status         : derivedStatus,
                    document_number: row.document_number,
                    failure_reason : row.failure_reason || null,
                    utr_not_found  : derivedUtrNotFound,
                    queue_position : queuePosition,
                };
            })
        );

        res.json(enriched);
    } catch (err) {
        console.error("Bulk Status Error:", err);
        res.status(500).json({ error: "Failed to fetch bulk status" });
    }
};
