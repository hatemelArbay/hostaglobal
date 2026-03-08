import mongoose from "mongoose";

const promoCodeSchema = new mongoose.Schema(
  {
    // Promo code (unique identifier)
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true
    },
    
    // Promo code name/description (multilingual)
    name: {
      en: { type: String, required: true },
      ar: { type: String, required: true }
    },
    
    // Description (multilingual)
    description: {
      en: { type: String },
      ar: { type: String }
    },
    
    // Discount type: "percentage" or "fixed"
    discountType: {
      type: String,
      enum: ["percentage", "fixed"],
      required: true,
      default: "percentage"
    },
    
    // Discount value (percentage or fixed amount)
    discountValue: {
      type: Number,
      required: true,
      min: 0
    },
    
    // Maximum discount amount (for percentage discounts)
    maxDiscountAmount: {
      type: Number,
      min: 0
    },
    
    // Minimum booking amount required to use this promo code
    minimumAmount: {
      type: Number,
      min: 0,
      default: 0
    },
    
    // Usage limits
    maxUses: {
      type: Number,
      min: 0
    }, // Total number of times this code can be used (null = unlimited)
    
    maxUsesPerUser: {
      type: Number,
      min: 0,
      default: 1
    }, // Maximum times a single user can use this code
    
    // Current usage count
    usedCount: {
      type: Number,
      default: 0,
      min: 0
    },
    
    // Valid date range
    validFrom: {
      type: Date,
      required: true
    },
    
    validUntil: {
      type: Date,
      required: true
    },
    
    // Applicable to specific property types
    applicablePropertyTypes: [{
      type: String,
      enum: ["villa", "apartment", "vacation home", "studio", "townhome", "house"]
    }], // Empty array = applies to all property types
    
    // Applicable to specific properties (by ID)
    applicableProperties: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property"
    }], // Empty array = applies to all properties
    
    // Is promo code active
    isActive: {
      type: Boolean,
      default: true
    },
    
    // Created by (admin user)
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    }
  },
  { timestamps: true }
);

// Index for efficient queries
promoCodeSchema.index({ code: 1, isActive: 1 });
promoCodeSchema.index({ validFrom: 1, validUntil: 1 });
promoCodeSchema.index({ isActive: 1, validFrom: 1, validUntil: 1 });

// Method to check if promo code is valid
promoCodeSchema.methods.isValid = function() {
  const now = new Date();
  return (
    this.isActive &&
    this.validFrom <= now &&
    this.validUntil >= now &&
    (!this.maxUses || this.usedCount < this.maxUses)
  );
};

// Method to check if user can use this promo code
promoCodeSchema.methods.canBeUsedByUser = function(userId, currentUsageCount = 0) {
  if (!this.isValid()) return false;
  if (this.maxUsesPerUser && currentUsageCount >= this.maxUsesPerUser) return false;
  return true;
};

export default mongoose.model("PromoCode", promoCodeSchema);
