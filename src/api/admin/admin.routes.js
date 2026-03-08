// src/api/admin/admin.routes.js
import express from "express";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";
import { upload } from "../../middlewares/multer.js";
import {
  getPendingPropertyOwners,
  getAllPropertyOwners,
  getPropertyOwnerById,
  updatePropertyOwner,
  approvePropertyOwner,
  rejectPropertyOwner,
  suspendPropertyOwner,
  deletePropertyOwnerAccount,
  getAllPropertiesForSuperAdmin,
  getPropertiesByStatus,
  getPropertyByIdForSuperAdmin,
  getPropertiesReadyForApproval,
  approveProperty,
  approveToInspectionOffer,
  approveToContracting,
  moveToPreparation,
  moveToLegalization,
  moveToSecondInspection,
  approveSecondInspection,
  activateProperty,
  rejectProperty,
  sendMissingItemsEmail,
  suspendProperty,
  setPropertyMaintenance,
  deletePropertyForSuperAdmin,
  updatePropertyInsurancePrice,
  updatePropertyDetails,
  quickUpdatePropertyPricing,
  updatePropertyCheckInOutAgent,
  getAllPackages,
  getPackageById,
  createPackage,
  updatePackage,
  deletePackage,
  getAllPromoCodes,
  getPromoCodeById,
  getPromoCodeByCode,
  createPromoCode,
  updatePromoCode,
  deletePromoCode,
  createUserAccount,
  getAllUsers,
  getUserById,
  updateUserAccount,
  deactivateUserAccount,
  activateUserAccount,
  deleteUserAccount,
  getAvailableRoles,
  getAllClients,
  verifyClientEmail,
  getAllAmenities,
  createAmenity,
  updateAmenity,
  deleteAmenity,
  getAllCriteria,
  createCriteria,
  updateCriteria,
  deleteCriteria,
  getAllClosureRequests,
  getClosureRequestById,
  approveClosureRequest,
  rejectClosureRequest,
  endClosureEarly,
  getEarlyCheckoutSettings,
  updateEarlyCheckoutSettings,
  getLateCheckoutSettings,
  updateLateCheckoutSettings,
  getCancellationPolicySettings,
  updateCancellationPolicySettings,
  getEarlyCheckoutRequests,
  approveEarlyCheckoutRequest,
  rejectEarlyCheckoutRequest
} from "./admin.controller.js";

const router = express.Router();

// All routes require authentication
// Allow both Admin and Super Admin to access these routes
// Super Admin has full access, Admin has read access to most routes
// Property Owners can access amenities and criteria endpoints
router.use(authMiddleware);

// ===== PROPERTY OWNER MANAGEMENT (Super Admin Only Actions) =====
// Get all property owners (Super Admin can view all)
router.get("/property-owners", getAllPropertyOwners);

// Get all pending property owners (Super Admin specific)
router.get("/property-owners/pending", getPendingPropertyOwners);

// Get property owner by ID (Super Admin can view more details)
router.get("/property-owners/:id", getPropertyOwnerById);

// Update property owner (Admin/Super Admin can update notes and type)
router.patch("/property-owners/:id", updatePropertyOwner);

// Approve property owner (Super Admin only)
router.patch("/property-owners/:id/approve", approvePropertyOwner);

// Reject property owner (Super Admin only)
router.patch("/property-owners/:id/reject", rejectPropertyOwner);

// Suspend property owner (Super Admin only)
router.patch("/property-owners/:id/suspend", suspendPropertyOwner);

// Delete property owner account (Super Admin only)
router.delete("/property-owners/:id", deletePropertyOwnerAccount);

// ===== PROPERTY MANAGEMENT (Super Admin Only Actions) =====
// Get all properties (Super Admin can view all)
router.get("/properties", getAllPropertiesForSuperAdmin);

// Get properties by status (Super Admin specific route)
router.get("/properties/status/:status", getPropertiesByStatus);

// Get properties ready for approval (Inspection_Completed) - Super Admin specific
router.get("/properties/ready-for-approval", getPropertiesReadyForApproval);

// Get property by ID (Super Admin can view more details)
router.get("/properties/:id", getPropertyByIdForSuperAdmin);

// Approve property (set finance & move to Preparation)
router.patch("/properties/:id/approve", approveProperty);
// Approve to Inspection Offer (Inspection_Completed → Inspection_Offer, draft contract + email) (Super Admin only)
router.patch("/properties/:id/approve-to-inspection-offer", approveToInspectionOffer);
// Approve to Contracting (legacy/override at Inspection_Offer)
router.patch("/properties/:id/approve-to-contracting", approveToContracting);
// Lifecycle moves (no finance)
router.patch("/properties/:id/move-to-preparation", moveToPreparation);
router.patch("/properties/:id/move-to-legalization", moveToLegalization);
router.patch("/properties/:id/move-to-second-inspection", moveToSecondInspection);
router.patch("/properties/:id/approve-second-inspection", approveSecondInspection);
// Activate property (Photo_Shooting only; body: finance data; sets Active) (Super Admin only)
router.patch("/properties/:id/activate", activateProperty);

// Reject property after inspection (Super Admin only)
router.patch("/properties/:id/reject", rejectProperty);

// Send missing items email (Admin and Super Admin)
router.post("/properties/:id/send-missing-items-email", sendMissingItemsEmail);

// Suspend property (Super Admin only)
router.patch("/properties/:id/suspend", suspendProperty);

// Set property to maintenance (Super Admin only)
router.patch("/properties/:id/maintenance", setPropertyMaintenance);

// Delete property (Super Admin only)
router.delete("/properties/:id", deletePropertyForSuperAdmin);

// Update property insurance price (Admin and Super Admin)
router.patch("/properties/:id/insurance-price", updatePropertyInsurancePrice);

// Update property check-in/check-out agent (Admin and Super Admin)
router.patch("/properties/:id/check-in-out-agent", updatePropertyCheckInOutAgent);

// Update property details (Admin and Super Admin - Admin cannot update insurancePrice and profitPercentage)
router.patch(
  "/properties/:id",
  upload.fields([
    { name: "images", maxCount: 20 },
    { name: "videos", maxCount: 10 },
    { name: "legalPapers", maxCount: 10 },
    { name: "buildingImages", maxCount: 10 },
    { name: "officialDocuments", maxCount: 10 },
    { name: "livingRoomPhoto", maxCount: 1 },
    { name: "roomPhotos", maxCount: 20 },
    { name: "bathroomPhotos", maxCount: 10 },
    { name: "balconyPhotos", maxCount: 10 },
    { name: "propertyOwnerId", maxCount: 1 },
    { name: "rentalOrOwnershipContract", maxCount: 1 },
    { name: "powerOfAttorney", maxCount: 1 }
  ]),
  updatePropertyDetails
);

// Quick update property pricing (Admin and Super Admin - Admin cannot update profitPercentage)
router.patch("/properties/:id/pricing", quickUpdatePropertyPricing);

// ===== PACKAGE MANAGEMENT (Super Admin ONLY) =====
// Get all packages
router.get("/packages", getAllPackages);

// Get package by ID
router.get("/packages/:id", getPackageById);

// Create package (Super Admin only)
router.post("/packages", createPackage);

// Update package (Super Admin only)
router.patch("/packages/:id", updatePackage);

// Delete package (Super Admin only)
router.delete("/packages/:id", deletePackage);

// ===== PROMO CODE MANAGEMENT (Admin and Super Admin) =====
// Get all promo codes
router.get("/promo-codes", getAllPromoCodes);

// Get promo code by ID
router.get("/promo-codes/:id", getPromoCodeById);

// Get promo code by code string
router.get("/promo-codes/code/:code", getPromoCodeByCode);

// Create promo code
router.post("/promo-codes", createPromoCode);

// Update promo code
router.patch("/promo-codes/:id", updatePromoCode);

// Delete promo code
router.delete("/promo-codes/:id", deletePromoCode);

// ===== USER ACCOUNT MANAGEMENT (Super Admin ONLY) =====
// NOTE: Only Super Admin can create users and view roles
// Admin role does NOT have access to these endpoints

// Get all available roles for user creation (Super Admin only)
router.get("/roles", getAvailableRoles);

// Create user account for any role (Super Admin only) - with file upload support
router.post(
  "/users",
  upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "idPhoto", maxCount: 1 }
  ]),
  createUserAccount
);

// Get all users with filters (Super Admin only)
router.get("/users", getAllUsers);

// Get user by ID (Super Admin only)
router.get("/users/:id", getUserById);

// Get all clients (Super Admin and Admin)
router.get("/clients", getAllClients);

// Verify client email (Super Admin and Admin)
router.patch("/clients/:id/verify-email", verifyClientEmail);

// Update user account (Super Admin only) - with file upload support
router.patch(
  "/users/:id",
  upload.fields([
    { name: "photo", maxCount: 1 },
    { name: "idPhoto", maxCount: 1 }
  ]),
  updateUserAccount
);

// Deactivate user account (Super Admin only)
router.patch("/users/:id/deactivate", deactivateUserAccount);

// Activate user account (Super Admin only)
router.patch("/users/:id/activate", activateUserAccount);

// Delete user account (Super Admin only)
router.delete("/users/:id", deleteUserAccount);

// ===== AMENITIES MANAGEMENT =====
// Get all amenities (Super Admin sees all, Property Owners see only active)
// Allow Property Owners to read amenities
router.get("/amenities", getAllAmenities);

// Create amenity (Super Admin only)
router.post("/amenities", authorize("Super_Admin"), createAmenity);

// Update amenity (Super Admin only)
router.patch("/amenities/:id", authorize("Super_Admin"), updateAmenity);

// Delete amenity (Super Admin only)
router.delete("/amenities/:id", authorize("Super_Admin"), deleteAmenity);

// ===== CRITERIA MANAGEMENT =====
// Get all criteria (Super Admin sees all with prices, Property Owners see only active without prices)
// Allow Property Owners to read criteria
router.get("/criteria", getAllCriteria);

// Create criteria (Super Admin only)
router.post("/criteria", authorize("Super_Admin"), createCriteria);

// Update criteria (Super Admin only)
router.patch("/criteria/:id", authorize("Super_Admin"), updateCriteria);

// Delete criteria (Super Admin only)
router.delete("/criteria/:id", authorize("Super_Admin"), deleteCriteria);

// ===== PROPERTY CLOSURE REQUEST MANAGEMENT (Admin and Super Admin) =====
// Get all closure requests (Admin and Super Admin)
router.get("/closure-requests", authorize("Admin", "Super_Admin"), getAllClosureRequests);

// Get closure request by ID (Admin and Super Admin)
router.get("/closure-requests/:id", authorize("Admin", "Super_Admin"), getClosureRequestById);

// Approve closure request (Admin and Super Admin)
router.patch("/closure-requests/:id/approve", authorize("Admin", "Super_Admin"), approveClosureRequest);

// Reject closure request (Admin and Super Admin)
router.patch("/closure-requests/:id/reject", authorize("Admin", "Super_Admin"), rejectClosureRequest);

// End closure early (cut closure days) - Admin and Super Admin
router.patch("/closure-requests/:id/end-early", authorize("Admin", "Super_Admin"), endClosureEarly);

// ===== EARLY CHECKOUT SETTINGS & REQUESTS (Super Admin only) =====
router.get("/early-checkout-settings", authorize("Super_Admin"), getEarlyCheckoutSettings);
router.patch("/early-checkout-settings", authorize("Super_Admin"), updateEarlyCheckoutSettings);
// ===== LATE CHECKOUT SETTINGS (Super Admin only) =====
router.get("/late-checkout-settings", authorize("Super_Admin"), getLateCheckoutSettings);
router.patch("/late-checkout-settings", authorize("Super_Admin"), updateLateCheckoutSettings);
router.get("/cancellation-policy-settings", authorize("Super_Admin"), getCancellationPolicySettings);
router.patch("/cancellation-policy-settings", authorize("Super_Admin"), updateCancellationPolicySettings);
router.get("/early-checkout-requests", authorize("Super_Admin"), getEarlyCheckoutRequests);
router.patch("/early-checkout-requests/:reservationId/approve", authorize("Super_Admin"), approveEarlyCheckoutRequest);
router.patch("/early-checkout-requests/:reservationId/reject", authorize("Super_Admin"), rejectEarlyCheckoutRequest);

// Apply authorization to all other routes (Admin and Super Admin)
router.use(authorize("Admin", "Super_Admin"));

// ===== CLIENT MANAGEMENT (Admin and Super Admin) =====
// Get all clients
router.get("/clients", getAllClients);

// Verify client email (Admin and Super Admin)
router.patch("/clients/:id/verify-email", verifyClientEmail);

export default router;

