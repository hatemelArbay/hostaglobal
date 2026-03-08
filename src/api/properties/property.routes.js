// src/api/properties/property.routes.js
import express from "express";
import multer from "multer";
import { 
  createProperty, 
  getPropertyById,
  getAllProperties,
  getFeaturedProperties,
  getPropertiesByOwner,
  updateProperty,
  deleteProperty,
  requestDisableProperty
} from "./property.controller.js";
import { protectOwner } from "../../middlewares/propertyOwnerAuth.middleware.js";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";

const router = express.Router();

// Multer setup for property media (images, videos) & documents
const storage = multer.memoryStorage();
const upload = multer({ 
  storage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB limit per file (for videos)
    files: 70 // Maximum 70 files total (includes up to 10 balcony photos)
  },
  fileFilter: (req, file, cb) => {
    // Accept all file types
    cb(null, true);
  }
});

// Multer error handler middleware
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ 
        message: 'File too large. Maximum size is 100MB per file.' 
      });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ 
        message: 'Too many files. Maximum is 20 images, 10 videos, and 10 documents.' 
      });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ 
        message: `Unexpected file field. Expected: images, videos, or officialDocuments` 
      });
    }
    return res.status(400).json({ message: `Multer error: ${err.message}` });
  }
  if (err) {
    return res.status(400).json({ message: err.message });
  }
  next();
};

// ===== PUBLIC ROUTES =====
// Get all properties (with filters) - Public access
router.get("/", getAllProperties);

// Get featured properties - Public access
router.get("/featured", getFeaturedProperties);

// Get property by ID - Public access
router.get("/:id", getPropertyById);

// ===== PROPERTY OWNER ROUTES =====
// Create property - Requires property owner authentication
router.post(
  "/create",
  protectOwner,
  upload.fields([
    { name: "images", maxCount: 20 },
    { name: "videos", maxCount: 10 },
    { name: "officialDocuments", maxCount: 10 },
    { name: "buildingImages", maxCount: 10 },
    { name: "legalPapers", maxCount: 10 },
    { name: "livingRoomPhoto", maxCount: 1 },
    { name: "roomPhotos", maxCount: 20 },
    { name: "bathroomPhotos", maxCount: 10 },
    { name: "balconyPhotos", maxCount: 10 },
    { name: "propertyOwnerId", maxCount: 1 },
    { name: "rentalOrOwnershipContract", maxCount: 1 },
    { name: "powerOfAttorney", maxCount: 1 }
  ]),
  handleMulterError,
  createProperty
);

// Get properties by owner - Requires property owner authentication
router.get("/owner/my-properties", protectOwner, getPropertiesByOwner);

// Request to disable property - Requires property owner authentication
router.post("/:id/request-disable", protectOwner, requestDisableProperty);

// Update property - Requires Super Admin authentication only
router.patch(
  "/:id",
  authMiddleware,
  authorize("Super_Admin"),
  upload.fields([
    { name: "images", maxCount: 20 },
    { name: "videos", maxCount: 10 },
    { name: "officialDocuments", maxCount: 10 }
  ]),
  handleMulterError,
  updateProperty
);

// Delete property - Requires property owner authentication
router.delete("/:id", protectOwner, deleteProperty);

export default router;
