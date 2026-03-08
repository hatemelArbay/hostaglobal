// src/api/operations/inspection.routes.js
import express from "express";
import multer from "multer";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";
import {
  getAssignedInspections,
  getInspectionById,
  submitInspectionResults
} from "./inspection.controller.js";

const router = express.Router();

// All routes require authentication and Operations role
router.use(authMiddleware);
router.use(authorize("Operations"));

// Multer setup for inspection photos
const storage = multer.memoryStorage();
const upload = multer({ 
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit per file
    files: 20 // Maximum 20 photos
  }
});

// Multer error handler
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File too large. Maximum size is 50MB per file.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ message: 'Too many files. Maximum is 20 photos.' });
    }
    return res.status(400).json({ message: `Multer error: ${err.message}` });
  }
  if (err) {
    return res.status(400).json({ message: err.message });
  }
  next();
};

// Get assigned inspections
router.get("/inspections", getAssignedInspections);

// Get inspection by ID
router.get("/inspections/:id", getInspectionById);

// Submit inspection results
router.post(
  "/inspections/:id/submit",
  upload.fields([{ name: "photos", maxCount: 20 }]),
  handleMulterError,
  submitInspectionResults
);

export default router;

