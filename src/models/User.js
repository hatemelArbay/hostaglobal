import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      immutable: true // Email cannot be changed
    },

    password: {
      type: String,
      required: true
    },

    role: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Role",
      required: true
    },

    // ID Number (Primary Key alternative - unique identifier)
    idNumber: {
      type: String,
      required: true,
      unique: true,
      index: true
    },

    // Photo (mandatory, changeable)
    photo: {
      url: { type: String, required: true },
      publicId: { type: String }
    },

    // ID Photo (PDF)
    idPhoto: {
      url: { type: String },
      publicId: { type: String }
    },

    // Phone number (changeable)
    phone: {
      type: String
    },

    // Company number (mandatory, changeable)
    companyNumber: {
      type: String,
      required: true
    },

    // Relevant phone numbers (two numbers, changeable)
    relevantPhoneNumbers: [{
      type: String
    }],

    // Address (changeable)
    address: {
      type: String
    },

    // Marital status (changeable)
    maritalStatus: {
      type: String,
      enum: ["Single", "Married", "Divorced", "Widowed"],
      default: "Single"
    },

    // Family members number (changeable)
    familyMembersNumber: {
      type: Number,
      default: 0
    },

    // Personal email (changeable)
    personalEmail: {
      type: String,
      lowercase: true
    },

    // Nationality (changeable)
    nationality: {
      type: String
    },

    // Gender (changeable)
    gender: {
      type: String,
      enum: ["Male", "Female"],
      required: true
    },

    isActive: {
      type: Boolean,
      default: true
    },
    emailVerified: {
      type: Boolean,
      default: false
    },

    emailVerificationToken: String,
    emailVerificationTokenExpires: Date,

    passwordResetToken: String,
    passwordResetExpires: Date
  },
  
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
