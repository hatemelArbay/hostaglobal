import mongoose from "mongoose";

const clientSchema = new mongoose.Schema(
  {
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    fullName: { type: String, trim: true },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },

    password: {
      type: String,
      required: true
    },

    phone: {
      type: String,
      required: true,
      trim: true
    },
    countryCode: { type: String, trim: true },
    nationality: { type: String, trim: true },

    idPhoto: {
      url: { type: String },
      publicId: { type: String }
    },

    dateOfBirth: {
      type: Date,
      required: true
    },

    gender: {
      type: String,
      enum: ["Male", "Female"],
      required: true
    },

    // Email verification
    emailVerified: {
      type: Boolean,
      default: false
    },
    emailVerificationToken: String,
    emailVerificationTokenExpires: Date,

    // Password reset
    passwordResetToken: String,
    passwordResetExpires: Date,

    // Account status
    isActive: {
      type: Boolean,
      default: true
    },

    // Saved/favorite properties (client only)
    savedProperties: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property"
    }]
  },
  { timestamps: true }
);

export default mongoose.model("Client", clientSchema);
