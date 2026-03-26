const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASS,
  port: process.env.DB_PORT || 5432,
  // ssl removed — using localhost PostgreSQL (no SSL required)
  options: "-c search_path=rossari"
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool,
};
