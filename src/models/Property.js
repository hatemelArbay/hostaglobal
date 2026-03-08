import mongoose from "mongoose";

const propertySchema = new mongoose.Schema(
  {
    // Short unique ID for easy reference
    shortId: { 
      type: String, 
      unique: true, 
      sparse: true,
      index: true 
    },

    // Multilingual fields
    title: {
      en: { type: String, required: true },
      ar: { type: String, required: true }
    },
    description: {
      en: { type: String },
      ar: { type: String }
    },

    owner: { type: mongoose.Schema.Types.ObjectId, ref: "PropertyOwner", required: true },

    // Property details
    propertyType: { 
      type: String, 
      enum: ["villa", "apartment", "vacation home", "studio", "townhome", "house"],
      required: true 
    },
    rooms: { type: Number, required: true },
    bathrooms: { type: Number, required: true },
    balconies: { type: Number, default: 0 },
    size: { type: Number },
    floors: { type: Number }, // Total number of floors in the building
    floorNumber: { type: Number }, // Which floor the apartment/unit is on
    price: { type: Number }, // Price per night (set by Super Admin when approving)
    profitPercentage: { type: Number, min: 0, max: 100 }, // Percentage taken as profit by organization
    insurancePrice: { type: Number }, // Fixed insurance price (set by Admin when approving property)
    maintenanceCostPercentage: { type: Number, min: 0, max: 100 }, // Expected percentage of maintenance cost for the property
    maxGuests: { type: Number, min: 1 }, // Allowed person number (set when approving / Edit Finance)
    extraFeesPerPerson: { type: Number, min: 0 }, // Extra fees per person in EGP (set when approving / Edit Finance)
    earlyCheckInFeePercentage: { type: Number, min: 0, max: 100 }, // Early check-in fee as % of price per night (Super Admin)
    lateCheckOutFeePercentage: { type: Number, min: 0, max: 100 }, // Late checkout fee as % of price per night (Super Admin)

    // Address (multilingual)
    address: {
      en: { type: String, required: true },
      ar: { type: String, required: true }
    },
    city: {
      en: { type: String },
      ar: { type: String }
    },
    country: {
      en: { type: String },
      ar: { type: String }
    },
    googleMapLink: { type: String },
    landmark: {
      en: { type: String },
      ar: { type: String }
    },

    // WiFi Information
    wifiName: { type: String },
    wifiPassword: { type: String },

    // Building & Furniture Age
    buildingAge: { type: Number }, // Age of the building in years
    furnitureAge: { type: Number }, // Age of the furniture in years

    // Apartment/Building Details
    apartmentsPerFloor: { type: Number }, // Number of apartments per floor (if not villa)
    isInCompound: { type: Boolean, default: false }, // Is the apartment separate or inside a compound
    compoundName: {
      en: { type: String },
      ar: { type: String }
    }, // Compound name (if inside compound)
    compoundFacilities: [{
      en: { type: String },
      ar: { type: String }
    }], // Facilities of the compound (if inside compound)
    buildingImages: [{ type: String }], // Building images from outside

    // Electricity Meter
    electricityMeterType: {
      type: String,
      enum: ["Prepaid Meter (Card Recharge)", "Postpaid Meter (Monthly Payment)", null],
      default: null
    },

    // Water Meter
    waterMeterType: {
      type: String,
      enum: ["Prepaid Meter (Card Recharge)", "Postpaid Meter (Monthly Payment)", null],
      default: null
    },

    // Property View
    propertyView: {
      type: String,
      enum: ["Front View", "Back View", null],
      default: null
    },

    // Access Code
    accessCode: { type: String }, // Access code of the apartment (if applicable)

    // Amenities (multilingual)
    amenities: [{
      en: { type: String },
      ar: { type: String }
    }],

    // Property Criteria/Checklist
    // Property owner selects criteria when submitting property (quantifiable: specify quantity)
    // Inspector verifies which criteria exist and confirms quantity
    criteria: [{
      name: {
        en: { type: String, required: true }, // e.g., "Bed 1.2 meter", "Pool", "WiFi"
        ar: { type: String, required: true }
      },
      category: {
        en: { type: String }, // e.g., "Bedroom", "Amenities", "Kitchen"
        ar: { type: String }
      },
      quantifiable: { type: Boolean, default: false },
      quantity: { type: Number }, // For quantifiable items - owner stated / inspector verified count
      verified: { type: Boolean, default: false }, // Inspector verification status
      verifiedAt: { type: Date }, // When inspector verified
      notes: {
        en: { type: String }, // Inspector notes about this criteria
        ar: { type: String }
      }
    }],

    // Media
    images: [{ type: String }],
    videos: [{ type: String }],
    
    // Room-specific photos
    livingRoomPhoto: { type: String }, // Living room photo (always required)
    roomPhotos: [{
      roomNumber: { type: Number, required: true }, // Room number (1, 2, 3, etc.)
      photoUrl: { type: String, required: true }
    }],
    bathroomPhotos: [{
      bathroomNumber: { type: Number, required: true }, // Bathroom number (1, 2, 3, etc.)
      photoUrl: { type: String, required: true }
    }],
    balconyPhotos: [{
      balconyNumber: { type: Number, required: true },
      photoUrl: { type: String, required: true }
    }],

    // Official documents
    officialDocuments: [{ type: String }],
    
    // Legal papers (PDF files) - Legacy support
    legalPapers: [{ type: String }],
    
    // Specific legal documents
    propertyOwnerId: { type: String }, // Property Owner ID document (PDF)
    rentalOrOwnershipContract: { type: String }, // Rental Contract or Ownership Contract (PDF)
    powerOfAttorney: { type: String }, // Power of Attorney (PDF, optional)

    // Property Status & Inspection Preferences
    currentPropertyState: {
      type: String,
      enum: ["Rented", "Vacant", "Available"],
      default: "Available"
    },
    readyForInspector: { type: Boolean, default: false },
    currentRentalProcess: {
      type: String,
      enum: ["Daily", "Monthly"],
      default: null
    },
    currentRentalRevenue: { type: Number, default: null },
    preferredInspectionTime: { type: String },

    // 360 virtual tour link
    tour360Url: { type: String },

    // Workflow - Phase 3: New listing flow statuses (keeps legacy for backwards compatibility)
    status: {
      type: String,
      enum: [
        "Request_Submission", "First_Inspection", "Inspection_Completed", "Inspection_Offer", "Contracting",
        "Preparation", "Second_Inspection", "Second_Inspection_Completed", "Legalization", "Photo_Shooting", "Active",
        "Pending", "Inspection", "Approved", "Rejected",
        "Disabled", "Suspended", "Maintenance", "Closed", "OnClosure"
      ],
      default: "Request_Submission"
    },
    // Contract response from owner (when status is Inspection_Offer)
    contractResponse: {
      type: String,
      enum: ["pending", "approved", "rejected", "meeting_requested"],
      default: "pending"
    },
    draftContractUrl: { type: String },
    // Store original status before closure (to restore when closure end date passes)
    statusBeforeClosure: {
      type: String
    },
    inspectionDate: { type: Date },
    inspectionLocation: { type: String }, // Location/place for inspection
    expectedReadyDate: { type: Date }, // Expected date when property will be ready for booking (set when approved)
    assignedInspector: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // Operations team member
    assignedCheckInOutAgent: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // Check-In/Check-Out Agent
    inspectionNotes: {
      en: { type: String },
      ar: { type: String }
    },
    inspectionFindings: {
      amenitiesVerified: [{ type: String }], // Amenities that were verified during inspection
      missingAmenities: [{ type: String }], // Amenities that were missing
      additionalNotes: { type: String },
      inspectionPhotos: [{ type: String }], // Photos taken during inspection
      inspectedAt: { type: Date }
    },

    // Disable Request
    disableRequested: { type: Boolean, default: false },
    disableRequestReason: { type: String },
    disableRequestedAt: { type: Date },

    // Featured property
    featured: { type: Boolean, default: false },

    // Packages & discounts (for later)
    packages: [{ type: mongoose.Schema.Types.ObjectId, ref: "Package" }],
    discount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

export default mongoose.model("Property", propertySchema);
