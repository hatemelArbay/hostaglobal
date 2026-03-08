import mongoose from "mongoose";

const leadImportSchema = new mongoose.Schema(
  {
    importedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    fileName: { type: String, required: true },
    rowCount: { type: Number, default: 0 },
    successCount: { type: Number, default: 0 },
    duplicateCount: { type: Number, default: 0 },
    errorCount: { type: Number, default: 0 },
    errors: [
      {
        row: { type: Number },
        message: { type: String }
      }
    ],
    status: {
      type: String,
      enum: ["PENDING", "COMPLETED", "FAILED"],
      default: "PENDING"
    }
  },
  { timestamps: true }
);

leadImportSchema.index({ createdAt: -1 });
leadImportSchema.index({ importedBy: 1 });

export default mongoose.model("LeadImport", leadImportSchema);
