// src/api/admin/propertyManagement.routes.js
// NOTE: These routes are for Admin role (Operations Manager)
// Admin can only assign inspectors and view properties
// Admin CANNOT create users or view roles (Super Admin only)
import express from "express";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";
import {
  getPendingProperties,
  getAllPropertiesForAdmin,
  getPropertyByIdForAdmin,
  assignInspector,
  getInspectionResults,
  getAvailableInspectors,
  rejectProperty,
  getInspectorCalendar,
  getAllPropertyOwnersForAdmin,
  getOperationsTeam,
  getInspectorAnalytics,
  getCheckInOutAgentAnalytics,
  getAvailableCheckInOutAgents
} from "./propertyManagement.controller.js";

const router = express.Router();

// All routes require authentication and Admin role
// Note: Super Admin can also access these routes because authorize middleware allows Super Admin to pass through
router.use(authMiddleware);
router.use(authorize("Admin"));

// IMPORTANT: More specific routes must come before generic ones
// to ensure proper route matching

// Get all pending properties (specific route)
router.get("/properties/pending", getPendingProperties);

// Get inspection results (specific route)
router.get("/properties/inspections/results", getInspectionResults);

// Assign inspector and set inspection date (specific route with param)
router.patch("/properties/:id/assign-inspector", assignInspector);

// Reject property (Admin can reject pending properties)
router.patch("/properties/:id/reject", rejectProperty);

// Get property by ID (generic route with param - must come after specific routes)
// Note: This will NOT match "ready-for-approval" because we validate ObjectId format
router.get("/properties/:id", getPropertyByIdForAdmin);

// Get all properties (with optional status filter) - generic route
router.get("/properties", getAllPropertiesForAdmin);

// Get available inspectors (Operations team members)
router.get("/inspectors", getAvailableInspectors);

// Get available check-in/check-out agents
router.get("/check-in-out-agents", getAvailableCheckInOutAgents);

// Get operations team (inspectors and check-in/check-out agents)
router.get("/operations-team", getOperationsTeam);

// Get inspector calendar (their assigned inspections)
router.get("/inspectors/:inspectorId/calendar", getInspectorCalendar);

// Get inspector analytics and performance metrics
router.get("/inspectors/:inspectorId/analytics", getInspectorAnalytics);

// Get check-in/check-out agent analytics and performance metrics
router.get("/check-in-out-agents/:agentId/analytics", getCheckInOutAgentAnalytics);

// Reject property (Admin can reject pending properties)
router.patch("/properties/:id/reject", rejectProperty);

// Get all property owners (Admin can view for dashboard statistics)
router.get("/property-owners", getAllPropertyOwnersForAdmin);

export default router;

