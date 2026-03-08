import mongoose from "mongoose";

/**
 * Platform-wide settings (singleton). One document per key or one doc for all.
 * Used for Super Admin–configurable early checkout fee and refund timeframe.
 */
const systemSettingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    value: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
  },
  { timestamps: true }
);

// Default early checkout settings structure (value for key "earlyCheckout")
// {
//   feeType: "percentage" | "fixed",
//   feeValue: Number,           // percentage (0-100) or fixed amount in EGP
//   refundDaysMin: Number,      // default 10
//   refundDaysMax: Number,      // default 14
// }

export default mongoose.model("SystemSettings", systemSettingsSchema);
