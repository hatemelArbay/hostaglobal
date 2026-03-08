import express from "express";
import authMiddleware from "../../middlewares/auth.middleware.js";
import authorize from "../../middlewares/role.middleware.js";
import { upload } from "../../middlewares/multer.js";
import {
  getOwners,
  getOwnerById,
  searchOwners,
  getProperties,
  getPropertyById,
  getLeads,
  getLeadById,
  createLead,
  updateLead,
  claimLead,
  convertLeadToOwner,
  logLeadCall,
  getLeadCallsByLeadId,
  getLeadCallHistory,
  importLeads,
  importLeadsExcel,
  getLeadImports,
  getCallLogs,
  getCallLogById,
  createCallLog,
  getTasks,
  getTasksMe,
  getTaskById,
  createTask,
  updateTask,
  getFollowUpsStuck,
  getAnalyticsMe,
  getAnalyticsTeam,
  getAnalyticsGlobal,
} from "./callCenter.controller.js";

const router = express.Router();

const allowedRoles = ["Call_Center_Agent", "Admin", "Super_Admin", "Super Admin"];

router.use(authMiddleware);
router.use(authorize(...allowedRoles));

// Read-only owners (summary + status). search before :id
router.get("/owners", getOwners);
router.get("/owners/search", searchOwners);
router.get("/owners/:id", getOwnerById);

// Read-only properties (summary + status/phase)
router.get("/properties", getProperties);
router.get("/properties/:id", getPropertyById);

// Leads (Phase 2) – calls and import routes before :id
router.get("/leads", getLeads);
router.get("/leads/calls", getLeadCallHistory);
router.post("/leads", createLead);
router.get("/leads/imports", getLeadImports);
router.post("/leads/import", importLeads);
router.post("/leads/import-excel", upload.single("file"), importLeadsExcel);
router.get("/leads/:id", getLeadById);
router.get("/leads/:id/calls", getLeadCallsByLeadId);
router.post("/leads/:id/calls", logLeadCall);
router.patch("/leads/:id", updateLead);
router.post("/leads/:id/claim", claimLead);
router.post("/leads/:id/convert", convertLeadToOwner);

// Call logs (Phase 2)
router.get("/call-logs", getCallLogs);
router.post("/call-logs", createCallLog);
router.get("/call-logs/:id", getCallLogById);

// Tasks (Phase 2/3)
router.get("/tasks", getTasks);
router.get("/tasks/me", getTasksMe);
router.post("/tasks", createTask);
router.get("/tasks/:id", getTaskById);
router.patch("/tasks/:id", updateTask);

// Follow-ups / stuck (Phase 3)
router.get("/follow-ups/stuck", getFollowUpsStuck);

// Analytics (Phase 4)
router.get("/analytics/me", getAnalyticsMe);
router.get("/analytics/team", getAnalyticsTeam);
router.get("/analytics/global", getAnalyticsGlobal);

export default router;
