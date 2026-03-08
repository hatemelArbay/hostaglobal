/**
 * Standalone script to seed property criteria
 * Run with: node src/config/runSeedCriteria.js
 */

import dotenv from "dotenv";
dotenv.config({ path: "./.env" });

import { connectDB } from "./db.js";
import { seedCriteria } from "./seedCriteria.js";

(async () => {
  try {
    console.log("🔌 Connecting to database...");
    await connectDB();

    console.log("🌱 Seeding property criteria...\n");
    await seedCriteria();

    console.log("\n✅ Criteria seeding completed successfully!");
    process.exit(0);
  } catch (error) {
    console.error("❌ Error seeding criteria:", error);
    process.exit(1);
  }
})();
