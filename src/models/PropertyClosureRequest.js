import mongoose from "mongoose";

const propertyClosureRequestSchema = new mongoose.Schema(
  {
    // Property for which closure is requested
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property",
      required: true,
      index: true
    },

    // Property owner who requested the closure
    propertyOwner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PropertyOwner",
      required: true,
      index: true
    },

    // Closure start date
    startDate: {
      type: Date,
      required: true,
      index: true
    },

    // Closure end date
    endDate: {
      type: Date,
      required: true,
      index: true,
      validate: {
        validator: function(value) {
          return value >= this.startDate;
        },
        message: "End date must be on or after start date"
      }
    },

    // Number of days requested for closure
    numberOfDays: {
      type: Number,
      required: true,
      min: 1
    },

    // Reason for closure (optional)
    reason: {
      type: String
    },

    // Request status
    status: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "Cancelled"],
      default: "Pending",
      index: true
    },

    // Admin/Super Admin who reviewed the request
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    },

    // Review date
    reviewedAt: {
      type: Date
    },

    // Admin/Super Admin notes (if rejected or for additional info)
    adminNotes: {
      type: String
    },

    // Validation results (stored when request is created/updated)
    validationResults: {
      exceedsMaxDaysPerYear: {
        type: Boolean,
        default: false
      },
      exceedsMaxDaysInPackage: {
        type: Boolean,
        default: false
      },
      hasBookingConflicts: {
        type: Boolean,
        default: false
      },
      conflictingReservations: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: "Reservation"
      }],
      totalClosureDaysThisYear: {
        type: Number,
        default: 0
      },
      totalClosureDaysInPackageThisYear: {
        type: Number,
        default: 0
      },
      maxDaysInPackagePerYear: {
        type: Number,
        default: 5
      },
      maxDaysPerYear: {
        type: Number,
        default: 20
      },
      packageDates: [{
        type: String
      }]
    }
  },
  { timestamps: true }
);

// Indexes for efficient queries
propertyClosureRequestSchema.index({ property: 1, startDate: 1, endDate: 1 });
propertyClosureRequestSchema.index({ propertyOwner: 1, status: 1 });
propertyClosureRequestSchema.index({ status: 1, createdAt: -1 });

// Virtual to check if request is active (approved and dates are current/future)
propertyClosureRequestSchema.virtual("isActive").get(function() {
  if (this.status !== "Approved") return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return this.endDate >= today;
});

export default mongoose.model("PropertyClosureRequest", propertyClosureRequestSchema);
