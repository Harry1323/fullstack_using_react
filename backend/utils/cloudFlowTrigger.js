// const axios = require('axios');

// const CLOUD_FLOW_URL = process.env.CLOUD_FLOW_URL;
// const CLOUD_FLOW_TOKEN = process.env.CLOUD_FLOW_TOKEN;

// exports.triggerCloudFlow = async (queueData) => {
//   if (!CLOUD_FLOW_URL) {
//     console.warn('CLOUD_FLOW_URL not configured, skipping flow trigger');
//     return { success: false, error: 'Not configured' };
//   }

//   try {
//     const headers = { 'Content-Type': 'application/json' };
    
//     // Add Bearer token if configured
//     if (CLOUD_FLOW_TOKEN) {
//       headers['Authorization'] = `Bearer ${CLOUD_FLOW_TOKEN}`;
//     }

//     const response = await axios.post(CLOUD_FLOW_URL, queueData, {
//       headers,
//       timeout: 30000,
//     });

//     console.log('Cloud Flow triggered successfully:', response.status);
//     return { success: true, data: response.data };
//   } catch (error) {
//     console.error('Cloud Flow trigger failed:', error.message);
//     return { success: false, error: error.message };
//   }
// };


const axios = require("axios");

const CLOUD_FLOW_URL = process.env.CLOUD_FLOW_URL;

exports.triggerCloudFlow = async (queueData) => {

  if (!CLOUD_FLOW_URL) {
    console.warn("CLOUD_FLOW_URL not configured, skipping flow trigger");
    return { success: false, error: "Flow URL not configured" };
  }

  try {

    const response = await axios.post(
      CLOUD_FLOW_URL,
      queueData,
      {
        headers: {
          "Content-Type": "application/json"
        },
        timeout: 30000
      }
    );

    console.log("Cloud Flow triggered successfully:", response.status);

    return {
      success: true,
      status: response.status,
      data: response.data
    };

  } catch (error) {

    console.error(
      "Cloud Flow trigger failed:",
      error.response?.status,
      error.response?.data || error.message
    );

    return {
      success: false,
      error: error.response?.data || error.message
    };

  }
};