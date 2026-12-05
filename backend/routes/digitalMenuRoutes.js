const express = require("express");
const digitalMenu = require("../controllers/digitalMenuController");
const { verifyToken } = require("../middleware/authMiddleware");

const router = express.Router();

router.get("/tables", digitalMenu.tables);
router.get("/catalogue", digitalMenu.catalogue);
router.post("/customer/register", digitalMenu.register);
router.get("/customer/me", digitalMenu.me);
router.get("/customer/points-history", digitalMenu.pointsHistory);
router.post("/orders", digitalMenu.createOrder);
router.post("/service-requests", digitalMenu.createServiceRequest);
router.get("/service-requests", verifyToken, digitalMenu.listServiceRequests);
router.patch(
  "/service-requests/:id/resolve",
  verifyToken,
  digitalMenu.resolveServiceRequest
);

module.exports = router;
