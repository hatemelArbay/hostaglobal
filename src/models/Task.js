import mongoose from "mongoose";

const taskTypeEnum = [
  "CALLBACK",
  "DOC_REMINDER",
  "INSPECTION_CONFIRM",
  "CONTRACT_FOLLOWUP",
  "LEGALIZATION_FOLLOWUP",
  "FINANCE_FOLLOWUP",
  "GENERAL_FOLLOWUP",
  "ESCALATION"
];

const taskSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ["LEAD", "OWNER", "PROPERTY"],
      required: true
    },
    entityId: { type: mongoose.Schema.Types.ObjectId, required: true },
    type: {
      type: String,
      enum: taskTypeEnum,
      required: true
    },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    dueDate: { type: Date, required: true },
    priority: {
      type: String,
      enum: ["LOW", "MEDIUM", "HIGH"],
      default: "MEDIUM"
    },
    status: {
      type: String,
      enum: ["OPEN", "DONE", "OVERDUE"],
      default: "OPEN"
    },
    title: { type: String, trim: true },
    description: { type: String },
    completedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

taskSchema.index({ entityType: 1, entityId: 1 });
taskSchema.index({ assignedTo: 1 });
taskSchema.index({ status: 1 });
taskSchema.index({ dueDate: 1 });

export default mongoose.model("Task", taskSchema);
