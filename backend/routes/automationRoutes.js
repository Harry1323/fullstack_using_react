const express = require("express");
const router = express.Router();
const automationController = require("../controllers/automationController");
const basicAuth = require("../middleware/basicAuthMiddleware");

// Cloud Flow endpoints (Basic Auth — same credentials as MT940)
router.get("/queue", basicAuth, automationController.getQueue);
router.post("/trigger", basicAuth, automationController.triggerProcessing);
router.post("/complete", basicAuth, automationController.completeProcessing);

module.exports = router;
