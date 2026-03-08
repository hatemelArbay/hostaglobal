import mongoose from "mongoose";

const packageSchema = new mongoose.Schema(
  {
    // Package name (multilingual)
    name: {
      en: { type: String, required: true },
      ar: { type: String, required: true }
    },
    
    // Package description (multilingual)
    description: {
      en: { type: String },
      ar: { type: String }
    },
    
    // Package price (discount or special price)
    price: { type: Number, required: true, min: 0 },
    
    // Selected dates for this package (array of dates)
    selectedDates: [{ type: Date, required: true }],
    
    // Package type (e.g., "Weekend", "Holiday", "Seasonal", "Custom")
    packageType: {
      type: String,
      enum: ["Weekend", "Holiday", "Seasonal", "Custom"],
      default: "Custom"
    },
    
    // Discount percentage (if applicable)
    discountPercentage: { type: Number, min: 0, max: 100, default: 0 },
    
    // Is package active
    isActive: { type: Boolean, default: true },
    
    // Maximum closure days per request (set by Super Admin)
    // If not set, defaults to 5 days
    maxClosureDaysPerRequest: {
      type: Number,
      min: 1,
      default: 5
    },
    
    // Properties that use this package (reverse reference)
    properties: [{ type: mongoose.Schema.Types.ObjectId, ref: "Property" }]
  },
  { timestamps: true }
);

// Index for efficient date queries
packageSchema.index({ selectedDates: 1 });
packageSchema.index({ isActive: 1 });

export default mongoose.model("Package", packageSchema);
