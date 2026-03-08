import mongoose from "mongoose";

const leadStatusEnum = [
  "NEW",
  "FOLLOW_UP",
  "IN_PROGRESS",
  "CONTACTED",
  "QUALIFIED",
  "CALLBACK_SCHEDULED",
  "NO_ANSWER",
  "WRONG_NUMBER",
  "NOT_INTERESTED",
  "CONVERTED"
];

const leadSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: leadStatusEnum,
      default: "NEW"
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    lastContactedAt: { type: Date, default: null },
    nextFollowUpAt: { type: Date, default: null },
    source: { type: String, trim: true },
    notes: { type: String },
    convertedToOwner: { type: mongoose.Schema.Types.ObjectId, ref: "PropertyOwner", default: null },
    convertedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

leadSchema.index({ phone: 1 });
leadSchema.index({ email: 1 });
leadSchema.index({ status: 1 });
leadSchema.index({ assignedTo: 1 });
leadSchema.index({ createdAt: -1 });

export default mongoose.model("Lead", leadSchema);
