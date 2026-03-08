import mongoose from "mongoose";

const callLogSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ["LEAD", "OWNER", "PROPERTY"],
      required: true
    },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    agent: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    channel: {
      type: String,
      enum: ["CALL", "WHATSAPP", "EMAIL"],
      required: true
    },
    outcome: { type: String, trim: true },
    notes: { type: String },
    nextFollowUpAt: { type: Date, default: null },
    callType: {
      type: String,
      enum: ["LISTING_VERIFICATION", "DOCUMENT_REMINDER", "INSPECTION_CONFIRM", "CONTRACT_FOLLOWUP", "GENERAL_INQUIRY", "OTHER"]
    },
    actionRequired: { type: String, trim: true }
  },
  { timestamps: true }
);

callLogSchema.index({ entityType: 1, entityId: 1 });
callLogSchema.index({ agent: 1, createdAt: -1 });

export default mongoose.model("CallLog", callLogSchema);
