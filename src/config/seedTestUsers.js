/**
 * Seed Test Users
 * Creates test users for all roles (except Super Admin)
 * Run this script to populate the database with test users for development/testing
 */

import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Role from "../models/Role.js";

// Test users configuration
const testUsers = [
  {
    fullName: "Admin Manager",
    email: "admin@test.com",
    password: "Admin123!",
    roleName: "Admin",
  },
  {
    fullName: "Operations Inspector 1",
    email: "inspector1@test.com",
    password: "Inspector123!",
    roleName: "Operations",
  },
  {
    fullName: "Operations Inspector 2",
    email: "inspector2@test.com",
    password: "Inspector123!",
    roleName: "Operations",
  },
  {
    fullName: "Financial Manager",
    email: "financial@test.com",
    password: "Financial123!",
    roleName: "Financial Team",
  },
  {
    fullName: "Booking Agent",
    email: "booking@test.com",
    password: "Booking123!",
    roleName: "Booking Agent",
  },
  {
    fullName: "Check-In Agent",
    email: "checkin@test.com",
    password: "Checkin123!",
    roleName: "Check-In/Check-Out Agent",
  },
  {
    fullName: "Housekeeping Manager",
    email: "housekeeping@test.com",
    password: "Housekeeping123!",
    roleName: "Housekeeping",
  },
  {
    fullName: "Marketing Manager",
    email: "marketing@test.com",
    password: "Marketing123!",
    roleName: "Marketing Team",
  },
  {
    fullName: "Test Client",
    email: "client@test.com",
    password: "Client123!",
    roleName: "Client",
  },
];

export const seedTestUsers = async () => {
  console.log("🌱 Starting to seed test users...\n");

  let createdCount = 0;
  let skippedCount = 0;

  for (const userData of testUsers) {
    try {
      // Check if user already exists
      const exists = await User.findOne({ email: userData.email });
      if (exists) {
        console.log(`⏭️  User already exists: ${userData.email} (${userData.roleName})`);
        skippedCount++;
        continue;
      }

      // Find the role
      const role = await Role.findOne({ name: userData.roleName });
      if (!role) {
        console.error(`❌ Role not found: ${userData.roleName}`);
        continue;
      }

      // Hash password
      const hashedPassword = await bcrypt.hash(userData.password, 12);

      // Create user
      await User.create({
        fullName: userData.fullName,
        email: userData.email.toLowerCase(),
        password: hashedPassword,
        role: role._id,
        isActive: true,
        emailVerified: true, // Auto-verify for test users
      });

      console.log(`✅ Created: ${userData.email} (${userData.roleName})`);
      createdCount++;
    } catch (error) {
      console.error(`❌ Error creating user ${userData.email}:`, error.message);
    }
  }

  console.log(`\n📊 Summary:`);
  console.log(`   Created: ${createdCount} users`);
  console.log(`   Skipped: ${skippedCount} users (already exist)`);
  console.log(`\n✅ Test users seeding completed!\n`);
};


