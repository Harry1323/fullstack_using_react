require('dotenv').config();

console.log("MAILTRAP_TOKEN raw:", JSON.stringify(process.env.MAILTRAP_TOKEN));
console.log("MAILTRAP_ENDPOINT raw:", JSON.stringify(process.env.MAILTRAP_ENDPOINT));

if (process.env.MAILTRAP_TOKEN && process.env.MAILTRAP_TOKEN.includes("/*")) {
    console.log("ISSUE DETECTED: Comments in .env are being read as part of the value!");
} else {
    console.log("Env vars seem to be parsed correctly (no C-style comments in value).");
}
