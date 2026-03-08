/**
 * Script to remove ALL reservations from the database (for fresh testing).
 * Run with: node clear-reservations.js
 *
 * Requires .env with MONGO_URI set.
 */

import dotenv from "dotenv";
dotenv.config({ path: "./.env" });

import mongoose from "mongoose";
import { connectDB } from "./src/config/db.js";
import Reservation from "./src/models/Reservation.js";

const run = async () => {
  try {
    await connectDB();
    const result = await Reservation.deleteMany({});
    console.log(`Deleted ${result.deletedCount} reservation(s) from the database.`);
  } catch (err) {
    console.error("Error clearing reservations:", err);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected from MongoDB.");
    process.exit(0);
  }
};

run();
