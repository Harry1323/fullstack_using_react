require('dotenv').config();
const db = require('./db');

async function checkSchema() {
  try {
    const res = await db.query("SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'rossari' AND table_name = 'master_customers';");
    console.log("Schema of rossari.master_customers:");
    console.table(res.rows);
  } catch(e) {
    console.error(e);
  } finally {
    process.exit(0);
  }
}

checkSchema();
