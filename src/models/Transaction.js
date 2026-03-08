import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    // Property owner who owns this transaction
    propertyOwner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PropertyOwner",
      required: true,
      index: true
    },
    
    // Related property (optional, for reference)
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property"
    },
    
    // Related reservation (optional, for reference)
    reservation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Reservation"
    },
    
    // Transaction type
    type: {
      type: String,
      enum: ["credit", "debit", "payout", "adjustment"],
      required: true
    },
    
    // Transaction amount (positive for credits, negative for debits)
    amount: {
      type: Number,
      required: true
    },
    
    // Transaction description
    description: {
      type: String,
      required: true
    },
    
    // Transaction status
    status: {
      type: String,
      enum: ["pending", "approved", "completed", "rejected"],
      default: "pending"
    },
    
    // Created by financial team member
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    
    // Approved by (if applicable)
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    },
    
    // Approval date
    approvedAt: {
      type: Date
    },
    
    // Additional notes
    notes: {
      type: String
    },
    
    // Transaction reference number
    referenceNumber: {
      type: String,
      unique: true,
      sparse: true
    }
  },
  { timestamps: true }
);

// Index for efficient queries
transactionSchema.index({ propertyOwner: 1, createdAt: -1 });
transactionSchema.index({ property: 1 });
transactionSchema.index({ reservation: 1 });
transactionSchema.index({ status: 1 });
transactionSchema.index({ type: 1 });

export default mongoose.model("Transaction", transactionSchema);
