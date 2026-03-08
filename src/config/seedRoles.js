import Role from "../models/Role.js";

const roles = [
  { name: "Super_Admin", permissions: ["ALL"] },
  { name: "Admin", permissions: ["MANAGE_PROPERTIES", "APPROVE_PROPERTIES", "ASSIGN_TASKS"] },
  { name: "Operations", permissions: ["INSPECT_PROPERTIES", "CHECK_IN_OUT"] },
  { name: "Financial Team", permissions: ["VIEW_FINANCES", "APPROVE_PAYOUTS"] },
  { name: "Property Owner", permissions: ["MANAGE_OWN_PROPERTIES"] },
  { name: "Booking Agent", permissions: ["MANAGE_BOOKINGS"] },
  { name: "Check-In/Check-Out Agent", permissions: ["CHECK_IN", "CHECK_OUT"] },
  { name: "Housekeeping", permissions: ["CLEAN_ROOMS"] },
  { name: "Marketing Team", permissions: ["ATTRACT_OWNERS"] },
  { name: "Client", permissions: ["BOOK_PROPERTIES"] },
  { name: "Call_Center_Agent", permissions: ["READ_OWNERS", "READ_PROPERTIES_SUMMARY", "MANAGE_LEADS", "MANAGE_CALL_LOGS", "MANAGE_TASKS", "CLAIM_LEADS", "SCHEDULE_FOLLOWUPS"] }
];

export const seedRoles = async () => {
  try {
    const count = await Role.countDocuments();
    if (count === 0) {
      await Role.insertMany(roles);
      console.log("Roles seeded successfully!");
    } else {
      // Add any new roles that exist in this list but not in the DB (e.g. Call_Center_Agent)
      for (const role of roles) {
        const exists = await Role.findOne({ name: role.name }).select("_id").lean();
        if (!exists) {
          await Role.create(role);
          console.log("Added missing role:", role.name);
        }
      }
    }
  } catch (error) {
    
    console.error("Error seeding roles:", error.message);
  }
};
