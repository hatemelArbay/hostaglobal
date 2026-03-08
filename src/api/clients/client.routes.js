import express from "express";
import {
  registerClient,
  loginClient,
  verifyEmail,
  resendVerificationEmail,
  getClientProfile,
  updateClientProfile,
  changePassword,
  getSavedProperties,
  addSavedProperty,
  removeSavedProperty
} from "./client.controller.js";
import { upload } from "../../middlewares/multer.js";
import authMiddleware from "../../middlewares/auth.middleware.js";

const router = express.Router();

// Public routes
router.post("/register", upload.single("idPhoto"), registerClient);
router.post("/login", loginClient);
router.get("/verify/:token", verifyEmail);
router.post("/resend-verification", resendVerificationEmail);

// Protected routes (require authentication)
router.get("/profile", authMiddleware, getClientProfile);
router.put("/profile", authMiddleware, upload.single("idPhoto"), updateClientProfile);
router.put("/change-password", authMiddleware, changePassword);

// Saved properties (client only)
router.get("/saved", authMiddleware, getSavedProperties);
router.post("/saved/:propertyId", authMiddleware, addSavedProperty);
router.delete("/saved/:propertyId", authMiddleware, removeSavedProperty);

export default router;
