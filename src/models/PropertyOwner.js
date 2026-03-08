import mongoose from "mongoose";

const propertyOwnerSchema = new mongoose.Schema({
  fullName: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String, required: true },
  password: { type: String, required: true },
  role: { type: mongoose.Schema.Types.ObjectId, ref: "Role", required: true },

  // ===== New Optional Fields =====
  personalPhoto: {
    url: String,
    publicId: String,
  },
  idCard: {
    url: String,
    publicId: String,
  },
  jobType: {
    type: String,
    enum: ["Private Sector", "Government Sector"],
  },
  nationality: { type: String },
  address: { type: String },
  gender: {
    type: String,
    enum: ["Male", "Female"],
  },
  type: {
    type: String,
    enum: ["Standard", "VIP"],
    default: "Standard",
  },
  notes: { type: String },
  // Bank Details
  bankDetails: {
    bankName: { type: String },
    accountHolderName: { type: String },
    accountNumber: { type: String },
    iban: { type: String },
    swiftCode: { type: String },
    branchName: { type: String },
  },

  officialDocuments: [
    {
      name: { type: String, required: true },
      url: { type: String, required: true },
      uploadedAt: { type: Date, default: Date.now }
    }
  ],

  documentBucket: [
    {
      name: { type: String, required: true },
      url: { type: String, required: true },
      uploadedBy: { type: String, enum: ["Super_Admin", "Property_Owner"], required: true },
      uploadedAt: { type: Date, default: Date.now },
      notes: String
    }
  ],

  wallet: { type: Number, default: 0 },

  status: { 
    type: String,
    enum: ["Pending", "Active", "Suspended", "Rejected"],
    default: "Pending"
  },

  // ===== Email Verification =====
  emailVerified: { type: Boolean, default: false },
  emailVerificationToken: { type: String },
  emailVerificationTokenExpires: { type: Date },

  // ===== Forgot Password =====
  passwordResetToken: { type: String },
  passwordResetExpires: { type: Date },

  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model("PropertyOwner", propertyOwnerSchema);
