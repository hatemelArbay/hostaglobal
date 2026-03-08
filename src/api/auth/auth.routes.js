import express from "express";
import {
  loginUser,
  registerClient,
  verifyEmail,
  forgotPassword,
  resetPassword,
} from "./auth.controller.js";

const router = express.Router();

router.post("/login", loginUser);
router.post("/register", registerClient);
router.get("/verify/:token", verifyEmail);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

export default router;
