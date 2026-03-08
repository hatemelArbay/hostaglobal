// src/api/reservations/reservation.routes.js
import express from "express";
import multer from "multer";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";
import {
  createReservation,
  validatePromoCode,
  getAllReservations,
  getReservationById,
  updateReservation,
  cancelReservation,
  deleteReservation,
  checkInReservation,
  checkOutReservation,
  updatePaymentStatus,
  getAvailableDates,
  getEarlyCheckInAvailable,
  getReservationStatistics,
  getHousekeepingTasks,
  startHousekeeping,
  completeHousekeeping,
  getItemsToProcess,
  getItemsReport,
  markMissingItemReplaced,
  markDamagedItemMaintained,
  submitDamagedItemsCosts,
  checkEarlyCheckoutAvailability,
  checkAddDaysAvailability,
  checkLateCheckoutAvailability,
  requestEarlyCheckout,
  requestLateCheckout,
  requestAddDays,
  getEarlyCheckoutSettingsForClient
} from "./reservation.controller.js";

const router = express.Router();

// Multer setup for guest ID photos
const storage = multer.memoryStorage();
const upload = multer({ 
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit per file
    files: 20 // Guest ID photos (2 per guest)
  },
  fileFilter: (req, file, cb) => {
    // Accept only image files
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

// Multer error handler
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File too large. Maximum size is 10MB per file.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ message: 'Too many files. Maximum is 20 files.' });
    }
    return res.status(400).json({ message: `Multer error: ${err.message}` });
  }
  if (err) {
    return res.status(400).json({ message: err.message });
  }
  next();
};

// All routes require authentication
router.use(authMiddleware);

// Public routes (authenticated users)
// Get available dates for a property (any authenticated user can check)
router.get("/available-dates", getAvailableDates);
// Check if early check-in is available for a property on a given check-in date
router.get("/early-checkin-available", getEarlyCheckInAvailable);
// Early checkout settings (client-readable: fee type/value, refund days)
router.get("/early-checkout-settings", getEarlyCheckoutSettingsForClient);

// Validate promo code (clients; optional for admins)
router.get("/promo-code/validate", validatePromoCode);

// Statistics route (Super Admin only)
router.get("/statistics", getReservationStatistics);

// Housekeeping tasks route (Housekeeping, Admin, Super Admin)
router.get("/housekeeping/tasks", getHousekeepingTasks);

// Items to process (Admin, Super Admin) - missing items to replace, damaged items cost to send
router.get("/items-to-process", getItemsToProcess);
// Items report (Admin, Super Admin) - full report of past replaced and damaged items
router.get("/items-report", getItemsReport);

// Client routes (clients can create and view their own reservations)
router.post("/", createReservation); // Clients can create, Admins can create on behalf
router.get("/", getAllReservations); // Clients see their own, Admins see all
// Stay modification – must be before /:id so they match first
router.get("/:id/early-checkout-availability", checkEarlyCheckoutAvailability);
router.get("/:id/add-days-availability", checkAddDaysAvailability);
router.get("/:id/late-checkout-availability", checkLateCheckoutAvailability);
router.patch("/:id/request-early-checkout", requestEarlyCheckout);
router.patch("/:id/request-late-checkout", requestLateCheckout);
router.patch("/:id/request-add-days", requestAddDays);
router.get("/:id", getReservationById); // Clients see their own, Admins see any
router.patch("/:id", updateReservation); // Clients can update their pending, Admins can update any
router.patch("/:id/cancel", cancelReservation); // Clients can cancel their own, Admins can cancel any

// Admin routes (require Admin or Super Admin role)
// Check-in and check-out (Check-In/Check-Out Agents and Admins)
// Check-in route with file upload support
router.patch("/:id/check-in", upload.any(), handleMulterError, checkInReservation);
router.patch("/:id/check-out", checkOutReservation);

// Housekeeping operations (Housekeeping, Admin, Super Admin) - Must come after /:id routes
router.patch("/:id/housekeeping/start", upload.any(), handleMulterError, startHousekeeping);
router.patch("/:id/housekeeping/complete", upload.any(), handleMulterError, completeHousekeeping);

// Items to process - mark replaced, mark damaged maintained, submit damaged costs (Admin, Super Admin)
router.patch("/:id/missing-items/:index/replace", markMissingItemReplaced);
router.patch("/:id/damaged-items/:index/maintain", markDamagedItemMaintained);
router.patch("/:id/damaged-items-costs", submitDamagedItemsCosts);

// Payment management (Admins only)
router.patch("/:id/payment", updatePaymentStatus);

// Super Admin routes (require Super Admin role)
// Delete reservation (Super Admin only)
router.delete("/:id", deleteReservation);

export default router;
