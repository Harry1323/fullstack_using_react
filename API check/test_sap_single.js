require('dotenv').config();
const axios = require('axios');
const https = require('https');

const SAP_USERNAME = process.env.SAP_USERNAME;
const SAP_PASSWORD = process.env.SAP_PASSWORD;
let SAP_API_URL = process.env.SAP_API_URL;

// Base url from .env
const baseUrl = SAP_API_URL.split('?')[0];
const expand = 'to_Customer,to_Customer/to_CustomerSalesArea';
const filter = "BusinessPartner eq '200001'";
const url = `${baseUrl}?$expand=${expand}&$filter=${filter}&$format=json`;

async function testFetch() {
    try {
        const encodedAuth = Buffer.from(`${SAP_USERNAME}:${SAP_PASSWORD.replace(/['"]+/g, '')}`).toString('base64');
        let config = {
          method: 'get',
          url: url,
          headers: { 
            'Authorization': `Basic ${encodedAuth}`, 
            'Cookie': 'sap-usercontext=sap-client=900'
          },
          httpsAgent: new https.Agent({ rejectUnauthorized: false })
        };

        const response = await axios.request(config);
        console.log(JSON.stringify(response.data, null, 2));
    } catch (error) {
        console.error("Error:", error.message);
        if (error.response) console.error(error.response.data);
    }
}

testFetch();
