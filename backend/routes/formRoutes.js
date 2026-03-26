const express = require("express");
const router = express.Router();
const formController = require("../controllers/formController");
const automationController = require("../controllers/automationController");
const authenticateToken = require("../middleware/authMiddleware");

router.post("/", authenticateToken, formController.submitForm);
router.get("/", authenticateToken, formController.getForms);
router.get("/status/:ref_id", authenticateToken, automationController.getStatus);
router.post("/status/bulk", authenticateToken, automationController.getBulkStatus);

module.exports = router;
