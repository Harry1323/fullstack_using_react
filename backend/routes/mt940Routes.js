const express = require("express");
const router = express.Router();
const mt940Controller = require("../controllers/mt940Controller");
const basicAuthMiddleware = require("../middleware/basicAuthMiddleware");

router.post("/", basicAuthMiddleware, mt940Controller.addRecord);
router.put("/:id", basicAuthMiddleware, mt940Controller.updateRecord);
router.post("/seed-sample", basicAuthMiddleware, mt940Controller.addSampleRecords);

module.exports = router;
