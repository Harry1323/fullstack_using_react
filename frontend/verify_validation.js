
const testCases = [
    { input: "123456", expected: "Valid (Cheque)" },
    { input: "123456789", expected: "Valid (Cheque)" },
    { input: "12345", expected: "Invalid" },
    { input: "1234567890", expected: "Invalid" },
    { input: "SBI123456789", expected: "Valid (UTR)" },
    { input: "123456789012", expected: "Valid (Numeric UTR)" }, // 12 digits numeric
    { input: "1234567890123456789012", expected: "Valid (UTR - 22 chars)" },
    { input: "SBI12345678", expected: "Invalid (11 chars)" },
];

function validate(ref) {
    const isNumeric = /^\d+$/.test(ref);
    if (isNumeric) {
        const isCheque = /^\d{6,9}$/.test(ref);
        const isUTR = /^\d{12,22}$/.test(ref);

        if (isCheque) return "Valid (Cheque)";
        if (isUTR) return "Valid (Numeric UTR)"; // or Valid (UTR)
        return "Invalid - Numeric format mismatch";
    } else {
        // Alphanumeric
        if (/^[a-zA-Z0-9]{12,22}$/.test(ref)) {
            return "Valid (UTR)";
        }
        return "Invalid - Alphanumeric format mismatch";
    }
}

console.log("--- Verification Results ---");
testCases.forEach((tc) => {
    const result = validate(tc.input);
    // Normalize result for simple "Valid" vs "Invalid" check if needed, 
    // but here we check descriptive output.
    let status = "FAIL";
    if (tc.expected.includes("Valid") && result.includes("Valid")) status = "PASS";
    if (tc.expected.includes("Invalid") && result.includes("Invalid")) status = "PASS";

    console.log(`Input: "${tc.input}" | Expected: ${tc.expected} | Actual: ${result} | Status: ${status}`);
});
