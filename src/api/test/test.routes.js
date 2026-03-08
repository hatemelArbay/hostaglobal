import express from "express";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";

const router = express.Router();

// SUPER_ADMIN only
router.get("/super-admin-test", authMiddleware, authorize("Super_Admin"), (req, res) => {
  res.json({ message: "Super_Admin access confirmed!" });
});

// Multiple roles test
router.get("/admin-ops-test", authMiddleware, authorize("ADMIN", "OPERATIONS_TEAM"), (req, res) => {
  res.json({ message: "ADMIN or OPERATIONS_TEAM access confirmed!" });
});

export default router;
