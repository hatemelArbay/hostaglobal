import mongoose from "mongoose";

const reservationSchema = new mongoose.Schema(
  {
    // Unique reservation number for easy reference (auto-generated)
    reservationNumber: {
      type: String,
      unique: true,
      required: false, // Will be generated in pre-save hook
      index: true
    },

    // Property being reserved
    property: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Property",
      required: true,
      index: true
    },

    // Client making the reservation
    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Client",
      required: true,
      index: true
    },

    // Booking dates
    checkInDate: {
      type: Date,
      required: true,
      index: true
    },
    checkOutDate: {
      type: Date,
      required: true,
      index: true,
      validate: {
        validator: function(value) {
          return value > this.checkInDate;
        },
        message: "Check-out date must be after check-in date"
      }
    },

    // Number of guests
    numberOfGuests: {
      type: Number,
      required: true,
      min: 1,
      default: 1
    },

    // Early check-in / late checkout (optional; fees are per hour as % of price per night)
    earlyCheckInHours: { type: Number, min: 0, max: 24, default: 0 },
    lateCheckOutHours: { type: Number, min: 0, max: 24, default: 0 },
    // Requested check-in time (when user selects specific time before standard 2 PM, e.g. 12:00 PM)
    requestedCheckInTime: { type: Date },
    // Requested check-out time for late checkout (when user stays past 12 PM, e.g. 2:00 PM)
    requestedCheckOutTime: { type: Date },

    // Pricing breakdown
    pricing: {
      // Base price per night
      pricePerNight: {
        type: Number,
        required: true,
        min: 0
      },
      // Number of nights
      numberOfNights: {
        type: Number,
        required: true,
        min: 1
      },
      // Subtotal (pricePerNight * numberOfNights)
      subtotal: {
        type: Number,
        required: true,
        min: 0
      },
      // Insurance price (if applicable)
      insurancePrice: {
        type: Number,
        default: 0,
        min: 0
      },
      // Discount amount (from promo code or package)
      discountAmount: {
        type: Number,
        default: 0,
        min: 0
      },
      // Promo code used (if any)
      promoCode: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "PromoCode"
      },
      // Package used (if any)
      package: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Package"
      },
      // Early check-in fee (per-hour % of price per night)
      earlyCheckInFee: { type: Number, default: 0, min: 0 },
      // Late checkout fee (per-hour % of price per night)
      lateCheckOutFee: { type: Number, default: 0, min: 0 },
      // Total amount before tax
      totalBeforeTax: {
        type: Number,
        required: true,
        min: 0
      },
      // Tax amount (if applicable)
      taxAmount: {
        type: Number,
        default: 0,
        min: 0
      },
      // Final total amount
      totalAmount: {
        type: Number,
        required: true,
        min: 0
      },
      // Currency (default: EGP)
      currency: {
        type: String,
        default: "EGP"
      }
    },

    // Reservation status
    status: {
      type: String,
      enum: [
        "Pending",           // Reservation created but not confirmed
        "Confirmed",         // Reservation confirmed and paid
        "CheckedIn",         // Guest has checked in
        "CheckedOut",        // Guest has checked out
        "Cancelled",         // Reservation cancelled
        "NoShow",            // Guest didn't show up
        "Refunded"           // Reservation cancelled and refunded
      ],
      default: "Pending",
      index: true
    },

    // Payment information
    payment: {
      // Payment status
      status: {
        type: String,
        enum: ["Pending", "Partial", "Paid", "Refunded", "Failed"],
        default: "Pending"
      },
      // Amount paid so far
      amountPaid: {
        type: Number,
        default: 0,
        min: 0
      },
      // Payment method
      method: {
        type: String,
        enum: ["Cash", "Credit Card", "Bank Transfer", "Online Payment", "Other"],
        default: "Cash"
      },
      // Payment date
      paidAt: {
        type: Date
      },
      // Payment transaction ID (for online payments)
      transactionId: {
        type: String
      },
      // Payment notes
      notes: {
        type: String
      }
    },

    // Check-in/Check-out agent assignment
    assignedCheckInOutAgent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    },

    // Check-in details
    checkIn: {
      // Actual check-in time
      checkedInAt: {
        type: Date
      },
      // Check-in agent who performed check-in
      checkedInBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
      },
      // Check-in notes
      notes: {
        type: String
      },
      // Photos taken during check-in (if any)
      photos: [{
        type: String
      }],
      // Guest information collected during check-in
      guests: [{
        name: {
          type: String,
          required: true
        },
        idFrontPhoto: {
          type: String // URL to uploaded ID front photo
        },
        idBackPhoto: {
          type: String // URL to uploaded ID back photo
        }
      }],
      // Criteria confirmed present at check-in (before client enters)
      criteriaConfirmed: [{
        criterionName: { type: String },
        criterionNameAr: { type: String },
        category: { type: String },
        quantifiable: { type: Boolean, default: false },
        quantity: { type: Number }, // For quantifiable items (e.g. blankets, spoons)
        present: { type: Boolean, default: true } // For non-quantifiable items
      }]
    },

    // Check-out details
    checkOut: {
      // Actual check-out time
      checkedOutAt: {
        type: Date
      },
      // Check-out agent who performed check-out
      checkedOutBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
      },
      // Check-out notes
      notes: {
        type: String
      },
      // Photos taken during check-out (if any)
      photos: [{
        type: String
      }],
      // Damaged items (cost estimate sent in 2-4 days; admin enters cost and sends email)
      damagedItems: [{
        name: { type: String },
        nameAr: { type: String },
        description: { type: String },
        cost: { type: Number },
        costSentAt: { type: Date },
        costSentBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        resolved: { type: Boolean, default: false },
        resolvedAt: { type: Date },
        resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        resolutionType: { type: String, enum: ["maintained"] }
      }],
      // Criteria confirmed present/missing at check-out
      criteriaConfirmed: [{
        criterionName: { type: String },
        criterionNameAr: { type: String },
        category: { type: String },
        quantifiable: { type: Boolean, default: false },
        quantity: { type: Number },
        present: { type: Boolean }
      }],
      // Items missing at check-out - deducted from insurance (to be replaced by admin)
      missingItems: [{
        name: { type: String },
        nameAr: { type: String },
        category: { type: String },
        quantity: { type: Number },
        clientPrice: { type: Number, default: 0 },
        replaced: { type: Boolean, default: false },
        replacedAt: { type: Date },
        replacedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" }
      }],
      // Total amount deducted from insurance (missing items)
      insuranceDeduction: {
        type: Number,
        default: 0,
        min: 0
      },
      // Additional deduction for damaged items (after admin sends cost email)
      damagedItemsDeduction: {
        type: Number,
        default: 0,
        min: 0
      }
    },

    // Housekeeping details
    housekeeping: {
      // Housekeeping status
      status: {
        type: String,
        enum: ["Pending", "InProgress", "Completed"],
        default: "Pending"
      },
      // Before cleaning photos
      beforePhotos: [{
        type: String
      }],
      // After cleaning photos
      afterPhotos: [{
        type: String
      }],
      // Started at
      startedAt: {
        type: Date
      },
      // Started by (housekeeping staff)
      startedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
      },
      // Completed at
      completedAt: {
        type: Date
      },
      // Completed by (housekeeping staff)
      completedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User"
      },
      // Cleaning duration in minutes (completedAt - startedAt), for reporting
      cleaningDurationMinutes: {
        type: Number,
        min: 0
      },
      // Housekeeping notes
      notes: {
        type: String
      }
    },

    // Special requests or notes from client
    specialRequests: {
      type: String
    },

    // Internal notes (visible only to admins)
    internalNotes: {
      type: String
    },

    // Cancellation information
    cancellation: {
      // Cancelled at
      cancelledAt: {
        type: Date
      },
      // Cancelled by (client ID or admin ID)
      cancelledBy: {
        type: mongoose.Schema.Types.ObjectId,
        refPath: "cancellation.cancelledByType"
      },
      // Type of user who cancelled
      cancelledByType: {
        type: String,
        enum: ["Client", "Admin", "Super_Admin", "System"]
      },
      // Cancellation reason
      reason: {
        type: String
      },
      // Cancellation fee (non-refundable amount retained)
      cancellationFee: {
        type: Number,
        default: 0,
        min: 0
      },
      // Refund amount (if applicable)
      refundAmount: {
        type: Number,
        default: 0,
        min: 0
      },
      // Refund processed
      refundProcessed: {
        type: Boolean,
        default: false
      },
      // Refund processed at
      refundProcessedAt: {
        type: Date
      }
    },

    // Booking source (where the booking came from)
    bookingSource: {
      type: String,
      enum: ["Website", "Phone", "Walk-in", "Partner", "Other"],
      default: "Website"
    },

    // Booking agent (if booked by a booking agent)
    bookingAgent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User"
    },

    // Early checkout flag: same-day (time only, no fee) or by-days (fee + refund). When set, all systems (e.g. check-in/check-out agent) see this reservation as early checkout.
    earlyCheckout: {
      type: {
        type: String,
        enum: ["sameDay", "byDays"]
      },
      status: {
        type: String,
        enum: ["pending", "approved", "rejected", "completed"],
        default: "pending"
      },
      requestedAt: { type: Date },
      // Same-day: requested checkout time on the original checkout date (no fee)
      requestedCheckOutTime: { type: Date },
      // By-days: requested new checkout date (1+ days before original)
      requestedCheckOutDate: { type: Date },
      originalCheckOutDate: { type: Date },
      // Calculated at request time (audit)
      calculatedFeeAmount: { type: Number, default: 0, min: 0 },
      calculatedRefundAmount: { type: Number, default: 0, min: 0 },
      // Final values (can be modified by Super Admin on approval)
      feeAmount: { type: Number, default: 0, min: 0 },
      refundAmount: { type: Number, default: 0, min: 0 },
      refundProcessedAt: { type: Date },
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      approvedAt: { type: Date },
      rejectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      rejectedAt: { type: Date },
      rejectionReason: { type: String },
      completedAt: { type: Date }
    },

    // Stay extension (when client requests to add days) – visible to check-in agent
    extendedStayRequestedAt: { type: Date },
    originalCheckOutDateBeforeExtension: { type: Date }
  },
  { 
    timestamps: true 
  }
);

// Indexes for efficient queries
reservationSchema.index({ property: 1, checkInDate: 1, checkOutDate: 1 });
reservationSchema.index({ client: 1, status: 1 });
reservationSchema.index({ status: 1, checkInDate: 1 });
reservationSchema.index({ assignedCheckInOutAgent: 1, status: 1 });
reservationSchema.index({ "payment.status": 1 });
reservationSchema.index({ "earlyCheckout.type": 1, "earlyCheckout.status": 1 });

// Pre-save middleware to generate reservation number
reservationSchema.pre("save", async function() {
  try {
    // Always generate reservation number if not set (for new documents)
    if (!this.reservationNumber || (this.isNew && !this.reservationNumber)) {
      // Generate unique reservation number: RES-YYYYMMDD-XXXXX
      const date = new Date();
      const dateStr = date.toISOString().slice(0, 10).replace(/-/g, "");
      
      // Ensure uniqueness
      const Reservation = mongoose.model("Reservation");
      let isUnique = false;
      let attempts = 0;
      let reservationNumber;
      
      while (!isUnique && attempts < 10) {
        const randomStr = Math.random().toString(36).substring(2, 7).toUpperCase();
        reservationNumber = `RES-${dateStr}-${randomStr}`;
        
        const existing = await Reservation.findOne({ reservationNumber });
        if (!existing) {
          isUnique = true;
        } else {
          attempts++;
        }
      }
      
      if (!isUnique) {
        // Fallback: use timestamp if we can't generate unique random string
        const timestamp = Date.now().toString(36).toUpperCase();
        reservationNumber = `RES-${dateStr}-${timestamp}`;
      }
      
      this.reservationNumber = reservationNumber;
    }
    
    // Calculate number of nights if not set
    if (this.checkInDate && this.checkOutDate && (!this.pricing || !this.pricing.numberOfNights)) {
      if (!this.pricing) {
        this.pricing = {};
      }
      const diffTime = Math.abs(this.checkOutDate - this.checkInDate);
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      this.pricing.numberOfNights = diffDays;
    }
  } catch (error) {
    // If there's an error in pre-save, throw it so Mongoose can handle it
    throw error;
  }
});

// Virtual for checking if reservation is active
reservationSchema.virtual("isActive").get(function() {
  return ["Pending", "Confirmed", "CheckedIn"].includes(this.status);
});

// Virtual for checking if reservation can be cancelled
reservationSchema.virtual("canBeCancelled").get(function() {
  return ["Pending", "Confirmed"].includes(this.status);
});

// Method to check date conflicts
reservationSchema.statics.checkDateConflict = async function(propertyId, checkInDate, checkOutDate, excludeReservationId = null) {
  const query = {
    property: propertyId,
    status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
    $or: [
      {
        checkInDate: { $lt: checkOutDate },
        checkOutDate: { $gt: checkInDate }
      }
    ]
  };
  
  if (excludeReservationId) {
    query._id = { $ne: excludeReservationId };
  }
  
  const conflictingReservation = await this.findOne(query);
  return conflictingReservation;
};

export default mongoose.model("Reservation", reservationSchema);
