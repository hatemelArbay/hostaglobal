import mongoose from "mongoose";

const maxRetries = 3;
const retryDelayMs = 5000;

export const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error("MONGO_URI is not set in .env");
    process.exit(1);
  }
  const options = {
    serverSelectionTimeoutMS: 15000, // 15s before timing out
    connectTimeoutMS: 15000,
  };
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await mongoose.connect(uri, options);
      console.log("MongoDB connected");
      return;
    } catch (err) {
      console.error(`MongoDB connection attempt ${attempt}/${maxRetries} failed:`, err.message || err);
      if (attempt === maxRetries) {
        console.error("Could not connect to MongoDB after", maxRetries, "attempts. Check MONGO_URI, network, and firewall.");
        process.exit(1);
      }
      console.log(`Retrying in ${retryDelayMs / 1000}s...`);
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
};
