import express from "express";
import authMiddleware from "../../middlewares/auth.middleware.js";
import { getUserProfile, updateUserProfile, updateUserCredentials } from "./user.controller.js";
import { upload } from "../../middlewares/multer.js";

const router = express.Router();

router.get("/me", authMiddleware, (req, res) => {
  res.json({
    message: "Protected route works",
    user: req.user
  });
});

// Get user profile
router.get("/profile", authMiddleware, getUserProfile);

// Update user profile (with file uploads)
router.put(
  "/profile",
  authMiddleware,
  upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "idPhoto", maxCount: 1 }
  ]),
  updateUserProfile
);

// Legacy endpoint for backward compatibility
router.put("/update", authMiddleware, updateUserCredentials);

export default router;
