import bcrypt from "bcryptjs";
import User from "../models/User.js";
import Role from "../models/Role.js";

export const seedSuperAdmin = async () => {
  const exists = await User.findOne({ email: "admin@hostglobal.com" });
  if (exists) return;

  const superAdminRole = await Role.findOne({ name: "Super_Admin" });

  if (!superAdminRole) {
    throw new Error("Super_Admin role not found");
  }

  const hashedPassword = await bcrypt.hash("Admin@123", 10);

  await User.create({
    fullName: "Super Admin",
    email: "admin@hostglobal.com",
    password: hashedPassword,
    role: superAdminRole._id
  });

  console.log("✅ Super Admin created (admin@hostglobal.com)");
};
