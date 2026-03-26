require('dotenv').config();
const axios = require('axios');
const { Pool } = require('pg');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { MailtrapClient } = require('mailtrap');

// ── Daily log file setup ─────────────────────────────────────────────────────
const logsDir = path.join(__dirname, 'logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir);
const logDate = new Date().toISOString().slice(0, 10);
const logFile = path.join(logsDir, `sap-sync-${logDate}.log`);

// ── In-memory log capture (for failure email) ────────────────────────────────
const logs = [];
const _log   = console.log.bind(console);
const _error = console.error.bind(console);
console.log   = (...a) => {
    const line = '[INFO]  ' + a.join(' ');
    _log(...a);
    logs.push(line);
    fs.appendFileSync(logFile, line + '\n');
};
console.error = (...a) => {
    const line = '[ERROR] ' + a.join(' ');
    _error(...a);
    logs.push(line);
    fs.appendFileSync(logFile, line + '\n');
};

const BATCH_SIZE = 100;
const SAP_USERNAME = process.env.SAP_USERNAME;
const SAP_PASSWORD = process.env.SAP_PASSWORD;
let SAP_API_URL = process.env.SAP_API_URL;

if (!SAP_API_URL.includes('format=json')) {
    SAP_API_URL += '&$format=json';
}

const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASS,
    port: process.env.DB_PORT || 5432,
});

async function sendMail(success, extraInfo = '') {
    try {
        const client = new MailtrapClient({
            endpoint: process.env.MAILTRAP_ENDPOINT,
            token: process.env.MAILTRAP_TOKEN,
        });

        const toList = (process.env.NOTIFY_TO || '').split(',').map(e => ({ email: e.trim() })).filter(e => e.email);
        const ccList = (process.env.NOTIFY_CC || '').split(',').map(e => ({ email: e.trim() })).filter(e => e.email);

        const subject = success
            ? `SAP API Sync - SUCCESS [${new Date().toLocaleString()}]`
            : `SAP API Sync - FAILED  [${new Date().toLocaleString()}]`;

        const body = success
            ? `<p>Hi Team,</p>
               <p>The SAP Master customer data updation has been completed successfully.</p>
               <br/>
               <p>This is a system generated email. Please do not reply on this email.</p>
               <br/>
               <p>Regards,<br/>RPA BOT.</p>`
            : `<p>Hi Team,</p>
               <p>The SAP Master customer data updation has <b style="color:red">FAILED</b>.</p>
               ${extraInfo ? `<p><b>Error:</b> ${extraInfo}</p>` : ''}
               <h4>Log Output:</h4>
               <pre style="background:#f4f4f4;padding:12px;font-size:13px;">${logs.join('\n')}</pre>
               <br/>
               <p>This is a system generated email. Please do not reply on this email.</p>
               <br/>
               <p>Regards,<br/>RPA BOT.</p>`;

        await client.send({
            from:     { email: 'app.dev@gcitsolutions.com', name: 'RPA BOT' },
            to:       toList,
            cc:       ccList,
            subject,
            html:     body,
            category: 'SAP Sync',
        });
        _log('Notification email sent.');
    } catch (e) {
        _error('Failed to send email:', e.message);
    }
}

async function initDB() {
    const createCustomerTableQuery = `
        CREATE TABLE IF NOT EXISTS rossari.master_customers (
            id SERIAL PRIMARY KEY,
            account_number VARCHAR(255),
            name VARCHAR(255),
            entity_code VARCHAR(255),
            division_code VARCHAR(255),
            UNIQUE(account_number, entity_code, division_code)
        );
    `;
    await pool.query(createCustomerTableQuery);
    console.log("Database initialized.");
}

async function fetchSAPData(skip = 0) {
    try {
        console.log(`Fetching from SAP API... Skip: ${skip}`);
        // Sanitize password from .env string quotes
        const encodedAuth = Buffer.from(`${SAP_USERNAME}:${SAP_PASSWORD.replace(/['"]+/g, '')}`).toString('base64');
        
        // Sanitize baseUrl to remove any existing $top, $skip or $format to avoid conflicts
        let baseUrl = SAP_API_URL.replace('http://', 'https://').replace(':8000', ':44300');
        baseUrl = baseUrl.split('&$top=')[0].split('&$skip=')[0].split('&$format=')[0];
        
        const url = `${baseUrl}&$top=${BATCH_SIZE}&$skip=${skip}&$format=json`;
        
        let config = {
          method: 'get',
          maxBodyLength: Infinity,
          url: url,
          headers: { 
            'Authorization': `Basic ${encodedAuth}`, 
            'Cookie': 'sap-usercontext=sap-client=900'
          },
          httpsAgent: new https.Agent({ rejectUnauthorized: false })
        };

        const response = await axios.request(config);
        const data = response.data;
        const entries = data?.d?.results || [];

        if (entries.length === 0) {
            console.log("No more records to fetch. Finished!");
            await sendMail(true);
            process.exit(0);
            return;
        }

        console.log(`Fetched ${entries.length} records in this batch.`);
        await saveToDatabase(entries);

        // Fetch next batch
        await fetchSAPData(skip + BATCH_SIZE);

    } catch (error) {
        const errMsg = `${error.response?.status || ''} ${error.response?.statusText || error.message}`;
        console.error("Error fetching data:", errMsg);
        if (error.response?.data) {
            console.error("SAP Error Details:", JSON.stringify(error.response.data));
        }
        await sendMail(false, errMsg);
        process.exit(1);
    }
}

async function saveToDatabase(entries) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const insertCustomerQuery = `
            INSERT INTO rossari.master_customers (account_number, name, entity_code, division_code)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (account_number, entity_code, division_code) DO UPDATE SET name = EXCLUDED.name;
        `;
        
        const insertEntityQuery = `
            INSERT INTO rossari.master_entities (code, name)
            VALUES ($1, $2)
            ON CONFLICT (code) DO NOTHING;
        `;
        
        let insertedCustomerCount = 0;

        for (const entry of entries) {
            const customercode = entry.BusinessPartner || '';
            const customername = entry.BusinessPartnerFullName || '';
            
            if (customercode) {
                // Try to find sales areas in various properties due to OData structure variations
                let salesAreas = [];
                const toCustomer = entry.to_Customer;
                
                if (toCustomer) {
                    if (toCustomer.to_CustomerSalesArea?.results) {
                        salesAreas = toCustomer.to_CustomerSalesArea.results;
                    } else if (Array.isArray(toCustomer.to_CustomerSalesArea)) {
                        salesAreas = toCustomer.to_CustomerSalesArea;
                    }
                }
                
                if (salesAreas.length === 0 && entry.to_CustomerSalesArea?.results) {
                    salesAreas = entry.to_CustomerSalesArea.results;
                }

                if (salesAreas.length > 0) {
                    for (const sa of salesAreas) {
                        const salesorg = sa.SalesOrganization || '';
                        const division = sa.Division || '';
                        
                        // Insert mapping
                        await client.query(insertCustomerQuery, [customercode, customername, salesorg, division]);
                        
                        // Dynamically add entity if it doesn't exist (using a generic name if not available)
                        if (salesorg) {
                           await client.query(insertEntityQuery, [salesorg, `Entity ${salesorg}`]);
                        }
                        
                        insertedCustomerCount++;
                    }
                } else {
                     // Still save the customer even without sales area mapping
                     await client.query(insertCustomerQuery, [customercode, customername, '', '']);
                     insertedCustomerCount++;
                }
            }
        }
        
        await client.query('COMMIT');
        console.log(`Successfully processed and saved ${insertedCustomerCount} records from this batch.`);
    } catch (error) {
        await client.query('ROLLBACK');
        console.error("Error saving to database:", error);
    } finally {
        client.release();
    }
}

// Start execution
(async () => {
    try {
        await initDB();
        await fetchSAPData(0);
    } catch (err) {
        console.error("Execution error:", err.message);
        await sendMail(false, err.message);
        process.exit(1);
    }
})();
