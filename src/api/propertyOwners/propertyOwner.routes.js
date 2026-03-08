import express from "express";
import multer from "multer";
import { registerOwner, loginOwner, verifyEmail, resendVerificationEmail, getOwnerProfile, updateOwnerCredentials, updateOwnerProfile, getOwnerReservations, getOwnerReservationById, getOwnerWallet, getOwnerTransactions, createClosureRequest, getOwnerClosureRequests, cancelClosureRequest, endClosureEarly, getDraftContract, submitContractResponse } from "./propertyOwner.controller.js";
import { upload } from "../../middlewares/multer.js";
import { protectOwner } from "../../middlewares/propertyOwnerAuth.middleware.js";

const router = express.Router();

// Multer error handler middleware
const handleMulterError = (err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File too large. Maximum size is 10MB.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ message: 'Too many files. Maximum is 10 files.' });
    }
    return res.status(400).json({ message: `Multer error: ${err.message}` });
  }
  if (err) {
    return res.status(400).json({ message: err.message });
  }
  next();
};

// Use upload.array('officialDocuments') for multiple files
router.post("/register", upload.array("officialDocuments"), handleMulterError, registerOwner);

// Other routes
router.post("/login", loginOwner);
router.get("/verify/:token", verifyEmail);
router.post("/resend-verification", resendVerificationEmail);
router.get("/profile", protectOwner, getOwnerProfile);
router.put("/update-credentials", protectOwner, updateOwnerCredentials);
router.put("/update-profile", protectOwner, upload.fields([{ name: 'personalPhoto', maxCount: 1 }, { name: 'idCard', maxCount: 1 }]), updateOwnerProfile);

// Financial & Reservations routes (Property Owner only)
router.get("/reservations", protectOwner, getOwnerReservations);
router.get("/reservations/:id", protectOwner, getOwnerReservationById);
router.get("/wallet", protectOwner, getOwnerWallet);
router.get("/transactions", protectOwner, getOwnerTransactions);

// Property Closure Requests (Property Owner only)
router.post("/closure-requests", protectOwner, createClosureRequest);
router.get("/closure-requests", protectOwner, getOwnerClosureRequests);
router.patch("/closure-requests/:id/cancel", protectOwner, cancelClosureRequest);
router.patch("/closure-requests/:id/end-early", protectOwner, endClosureEarly);

// Draft contract PDF (redirect to Cloudinary URL; owner only)
router.get("/properties/:id/draft-contract", protectOwner, getDraftContract);
// Contract response (Inspection_Offer: approve / decline / request meeting)
router.patch("/properties/:id/contract-response", protectOwner, submitContractResponse);

export default router;
