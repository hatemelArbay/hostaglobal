import mongoose from "mongoose";

const criteriaSchema = new mongoose.Schema(
  {
    name: {
      en: { type: String, required: true },
      ar: { type: String, required: true }
    },
    category: {
      en: { type: String },
      ar: { type: String }
    },
    propertyOwnerPrice: { type: Number }, // Price for property owner (if empty, not purchasable)
    clientPrice: { type: Number }, // Price for client (if empty, not purchasable)
    quantifiable: { type: Boolean, default: false }, // e.g. blanket, spoon - can specify quantity
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

export default mongoose.model("Criteria", criteriaSchema);
