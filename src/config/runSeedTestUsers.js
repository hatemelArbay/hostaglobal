/**
 * Standalone script to seed test users
 * Run with: node src/config/runSeedTestUsers.js
 */

import dotenv from "dotenv";
dotenv.config({ path: "./.env" });

import { connectDB } from "./db.js";
import { seedTestUsers } from "./seedTestUsers.js";

(async () => {
  try {
    console.log("🔌 Connecting to database...");
    await connectDB();
    
    console.log("🌱 Seeding test users...\n");
    await seedTestUsers();
    
    console.log("\n✅ Seeding completed successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding test users:", error);
    process.exit(1);
  }
})();

