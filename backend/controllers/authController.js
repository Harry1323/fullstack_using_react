const mailSender = require("../utils/mailSender");
const db = require("../db");
const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET || "rossari_secret_key_2025";

exports.sendOtp = async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required" });

  const otp = Math.floor(100000 + Math.random() * 900000).toString();

  try {
    console.log(`[OTP] Sending OTP ${otp} to ${email}`);

    await db.query(
      `INSERT INTO rossari.otp_codes (email, otp_code) 
       VALUES ($1, $2) 
       ON CONFLICT (email) 
       DO UPDATE SET otp_code = $2, created_at = CURRENT_TIMESTAMP`,
      [email, otp]
    );
    const mailResponse = await mailSender(
      [{ email: email }],
      "Password creation",
      `
      <h3>Your OTP Code is:</h3>
      <h1>${otp}</h1>
      <p>This OTP is valid for 5 minutes only.</p>
      `,
      "OTP for Rossari"
    );
    if (mailResponse.success) {
    } else {
      // Log the error message and handle accordingly
      console.error("Failed to send verification email:", mailResponse.message);
      return res
        .status(501)
        .json({ success: false, error: mailResponse.message });
    }
    res.json({ message: "OTP sent successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.login = async (req, res) => {
  const { email, otp } = req.body;
  if (!email || !otp)
    return res.status(400).json({ error: "Email and OTP required" });

  try {
    const result = await db.query(
      `SELECT * FROM rossari.otp_codes WHERE email = $1 AND otp_code = $2`,
      [email, otp]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: "Invalid OTP" });
    }

    // Check if admin
    const adminCheck = await db.query(
      `SELECT * FROM rossari.admins WHERE email = $1`,
      [email]
    );
    const role = adminCheck.rows.length > 0 ? "ADMIN" : "USER";

    // Generate JWT
    const token = jwt.sign({ email, role }, JWT_SECRET, { expiresIn: "24h" });

    // Clear OTP
    await db.query(`DELETE FROM rossari.otp_codes WHERE email = $1`, [email]);

    // Track Login
    await db.query(
      `INSERT INTO rossari.user_activity (email, login_time) VALUES ($1, CURRENT_TIMESTAMP)`,
      [email]
    );

    res.json({ token, user: { email, role } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error" });
  }
};

exports.logout = async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: "Email is required" });

  try {
    // Update the latest login record with logout time
    await db.query(
      `UPDATE rossari.user_activity 
       SET logout_time = CURRENT_TIMESTAMP 
       WHERE id = (
         SELECT id FROM rossari.user_activity
         WHERE email = $1 AND logout_time IS NULL
         ORDER BY login_time DESC
         LIMIT 1
       )`,
      [email]
    );
    res.json({ message: "Logged out successfully" });
  } catch (err) {
    console.error("Logout validation failed:", err);
    // Even if DB update fails, we tell frontend it's ok so they clear token
    res.json({ message: "Logged out" });
  }
};

exports.getUserActivity = async (req, res) => {
  try {
    const result = await db.query(
      `SELECT email, login_time, logout_time FROM rossari.user_activity ORDER BY login_time DESC LIMIT 100`
    );
    res.json(result.rows);
  } catch (err) {
    console.error("Failed to fetch activity:", err);
    res.status(500).json({ error: "Failed to fetch activity" });
  }
};

exports.validate = (req, res) => {
  res.json({ user: req.user });
};
