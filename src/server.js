// Load env first so EMAIL_* etc. are set before any module (e.g. email.js) is loaded
import "./loadEnv.js";

import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import { connectDB } from "./config/db.js";
import { seedRoles } from "./config/seedRoles.js";
// import { seedSuperAdmin } from "./config/seedSuperAdmin.js";
import "./models/Role.js";

import authRoutes from "./api/auth/auth.routes.js";
import userRoutes from "./api/users/user.routes.js";
import propertyOwnerRoutes from "./api/propertyOwners/propertyOwner.routes.js";
import clientRoutes from "./api/clients/client.routes.js";
import testRoutes from "./api/test/test.routes.js";
import propertyRoutes from "./api/properties/property.routes.js";
import adminRoutes from "./api/admin/admin.routes.js";
import adminPropertyRoutes from "./api/admin/propertyManagement.routes.js";
import operationsRoutes from "./api/operations/inspection.routes.js";
import reservationRoutes from "./api/reservations/reservation.routes.js";
import callCenterRoutes from "./api/callCenter/callCenter.routes.js";
import contactRoutes from "./api/contact/contact.routes.js";
import { initializeClosureStatuses, updatePropertyStatusesForClosures } from "./utils/propertyClosureScheduler.js";

const app = express();

// Middleware - order matters!
// CORS: production = dashboard + client only; development = localhost + any origin
const productionOrigins = ['https://admin.hostaglobal.com', 'https://hostaglobal.com'];
app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // same-origin or non-browser
    if (process.env.NODE_ENV === 'production') {
      return cb(null, productionOrigins.includes(origin));
    }
    return cb(null, true); // development: allow localhost and any origin
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept'],
  credentials: false,
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/property-owner", propertyOwnerRoutes);
app.use("/api/clients", clientRoutes);
app.use("/api/test", testRoutes);
app.use("/api/property", propertyRoutes);
// Client app aliases (same handlers, different path prefix)
app.use("/api/properties", propertyRoutes);
app.use("/api/bookings", reservationRoutes);

// IMPORTANT: Route registration order matters!
// Super Admin routes MUST be registered BEFORE Admin routes
// This ensures Super Admin-specific routes (like /properties/ready-for-approval) are matched first
// Admin routes will still work because the authorize middleware allows Super Admin to access Admin routes
// Admin users can still access their routes because Admin routes are registered second
app.use("/api/admin", adminRoutes); // Super Admin routes (registered first - specific routes take priority)
app.use("/api/admin", adminPropertyRoutes); // Admin property management routes (registered second - generic routes)

app.use("/api/operations", operationsRoutes); // Operations/Inspector routes
app.use("/api/reservations", reservationRoutes); // Reservation/Booking routes
app.use("/api/call-center", callCenterRoutes); // Call Center (read-only owners/properties; Phase 2+ leads, tasks)
app.use("/api/contact", contactRoutes); // Contact form (client website)

// Health check
app.get("/", (req, res) => {
  res.json({ status: "OK", message: "Server is running" });
});

// Connect to database
connectDB().then(async () => {
  // Ensure all roles exist (adds any missing e.g. Call_Center_Agent)
  try {
    await seedRoles();
  } catch (error) {
    console.error("Error seeding roles:", error);
  }
  // Initialize property closure statuses on server start
  try {
    await initializeClosureStatuses();
  } catch (error) {
    console.error("Error initializing closure statuses:", error);
  }

  // Set up daily scheduler to check and update property statuses for closures
  // Run every day at midnight (00:00:00)
  const scheduleDailyClosureCheck = () => {
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
    
    const msUntilMidnight = tomorrow.getTime() - now.getTime();
    
    // Run first check after midnight
    setTimeout(() => {
      updatePropertyStatusesForClosures();
      
      // Then run every 24 hours
      setInterval(() => {
        updatePropertyStatusesForClosures();
      }, 24 * 60 * 60 * 1000); // 24 hours in milliseconds
    }, msUntilMidnight);
  };

  scheduleDailyClosureCheck();
}).catch((error) => {
  console.error("Database connection error:", error);
});

// seedSuperAdmin();

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
