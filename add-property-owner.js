/**
 * Script to add a property owner directly to the database
 * Run with: node add-property-owner.js
 *
 * Usage: Edit the ownerData object below or pass env vars
 * API_URL is not needed - connects directly to MongoDB via MONGO_URI
 */

import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import PropertyOwner from "./src/models/PropertyOwner.js";
import Role from "./src/models/Role.js";
import { connectDB } from "./src/config/db.js";

const ownerData = {
  fullName: "Youssef Farid",
  email: "youseffarid292@gmail.com",
  phone: "+201000000000",
  password: "PropertyOwner123!",
};

const addPropertyOwner = async () => {
  try {
    await connectDB();

    const existingOwner = await PropertyOwner.findOne({
      email: ownerData.email.toLowerCase(),
    });
    if (existingOwner) {
      console.log("⚠️  Property owner with this email already exists:", ownerData.email);
      console.log("   Owner ID:", existingOwner._id.toString());
      process.exit(0);
      return;
    }

    const ownerRole = await Role.findOne({ name: "Property_Owner" });
    if (!ownerRole) {
      console.error("❌ Property_Owner role not found in database. Run seed scripts first.");
      process.exit(1);
    }

    const hashedPassword = await bcrypt.hash(ownerData.password, 10);

    const newOwner = new PropertyOwner({
      fullName: ownerData.fullName,
      email: ownerData.email.toLowerCase(),
      phone: ownerData.phone,
      password: hashedPassword,
      role: ownerRole._id,
      status: "Active",
      emailVerified: true,
    });

    await newOwner.save();

    console.log("✅ Property owner added successfully");
    console.log("   ID:", newOwner._id.toString());
    console.log("   Email:", newOwner.email);
    console.log("   Full Name:", newOwner.fullName);
    console.log("   Status:", newOwner.status);
    console.log("\n   Temporary password:", ownerData.password, "(user should change it)");
  } catch (error) {
    console.error("❌ Error:", error.message);
    process.exit(1);
  } finally {
    await mongoose.connection.close();
    process.exit(0);
  }
};

addPropertyOwner();
