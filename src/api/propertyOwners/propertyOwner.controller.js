// src/api/propertyOwners/propertyOwner.controller.js
import mongoose from "mongoose";
import PropertyOwner from "../../models/PropertyOwner.js";
import User from "../../models/User.js";
import Role from "../../models/Role.js";
import Property from "../../models/Property.js";
import Reservation from "../../models/Reservation.js";
import PropertyClosureRequest from "../../models/PropertyClosureRequest.js";
import Package from "../../models/Package.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import cloudinary from "../../config/cloudinary.js";
import generateToken from "../../utils/generateToken.js";
import { sendPropertyOwnerWelcomeEmail, sendPropertyOwnerVerificationEmail } from "../../utils/email.js";



// ===== Helper: upload file buffer to Cloudinary with timeout =====
const uploadToCloudinary = (fileBuffer, folderName = "property_owners/temp", fileInfo = {}) => {
  return new Promise((resolve, reject) => {
    // Set a timeout of 30 seconds for upload
    const timeout = setTimeout(() => {
      reject(new Error("Cloudinary upload timeout - upload took too long"));
    }, 30000);

    // Determine resource type based on file extension or mimetype
    let resourceType = "auto";
    const originalname = fileInfo.originalname || "";
    const mimetype = fileInfo.mimetype || "";
    
    // Check if it's a PDF
    if (originalname.toLowerCase().endsWith('.pdf') || mimetype === 'application/pdf') {
      resourceType = "raw"; // PDFs should use "raw" resource type
    } else if (mimetype && mimetype.startsWith('image/')) {
      resourceType = "image";
    } else if (mimetype && mimetype.startsWith('video/')) {
      resourceType = "video";
    }

    const uploadOptions = {
      resource_type: resourceType,
      folder: folderName // Ensure folder is explicitly set - this will be used by Cloudinary
    };
    
    // Debug: Log the folder being used
    console.log(`📁 Uploading to Cloudinary folder: ${folderName}, resourceType: ${resourceType}`);

    // For raw files (PDFs), preserve the filename with extension
    if (resourceType === "raw" && originalname) {
      uploadOptions.use_filename = true;
      uploadOptions.unique_filename = true;
      uploadOptions.overwrite = false;
      
      // Include extension in public_id for raw files so Cloudinary preserves it in URL
      // IMPORTANT: public_id should NOT include the folder path - only the filename
      // The folder is set separately in uploadOptions.folder above
      const fileExtension = originalname.split('.').pop();
      const baseName = originalname.replace(/\.[^/.]+$/, ""); // Remove extension
      uploadOptions.public_id = `${baseName}_${Date.now()}.${fileExtension}`;
    }

    cloudinary.uploader.upload_stream(
      uploadOptions,
      (error, result) => {
        clearTimeout(timeout);
        if (error) {
          console.error("Cloudinary upload error:", error);
          reject(error);
        } else {
          resolve(result);
        }
      }
    ).end(fileBuffer);
  });
};

// ===== REGISTER PROPERTY OWNER =====
export const registerOwner = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { fullName, email, phone, password, jobType, nationality, address, gender } = req.body;

    // Reject if email is already used by a staff member (User table). Same email may be used as property owner and as client.
    const existingStaff = await User.findOne({ email: email.trim().toLowerCase() });
    if (existingStaff) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ message: "Email already taken." });
    }

    // Get Property Owner role
    const ownerRole = await Role.findOne({ name: "Property_Owner" });
    if (!ownerRole) {
      await session.abortTransaction();
      session.endSession();
      return res.status(500).json({ message: "Property Owner role not found. Please contact administrator." });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Generate email verification token
    const emailVerificationToken = crypto.randomBytes(32).toString("hex");
    const emailVerificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000; // 24 hours

    // Parse bankDetails from FormData (it comes as a JSON string)
    let bankDetails = null;
    if (req.body.bankDetails) {
      try {
        bankDetails = typeof req.body.bankDetails === 'string' 
          ? JSON.parse(req.body.bankDetails) 
          : req.body.bankDetails;
      } catch (error) {
        console.error("Error parsing bankDetails:", error);
        bankDetails = null;
      }
    }

    // Handle official documents upload
    const officialDocuments = [];
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        try {
          const uploadResult = await uploadToCloudinary(
            file.buffer,
            "property_owners/official-documents",
            {
              originalname: file.originalname,
              mimetype: file.mimetype
            }
          );

          officialDocuments.push({
            name: file.originalname,
            url: uploadResult.secure_url,
            uploadedAt: new Date()
          });
        } catch (uploadError) {
          console.error(`Error uploading document ${file.originalname}:`, uploadError);
          // Continue with other documents even if one fails
        }
      }
    }

    // Create new property owner
    const newOwner = new PropertyOwner({
      fullName,
      email,
      phone,
      password: hashedPassword,
      role: ownerRole._id,
      jobType: jobType || undefined,
      nationality: nationality || undefined,
      address: address || undefined,
      gender: gender || undefined,
      bankDetails: bankDetails || undefined,
      officialDocuments: officialDocuments.length > 0 ? officialDocuments : undefined,
      emailVerificationToken,
      emailVerificationTokenExpires,
      emailVerified: false,
      status: "Active"
    });

    await newOwner.save({ session });

    await session.commitTransaction();
    session.endSession();

    // Send single welcome email with verification button and link (no separate verification email)
    try {
      await sendPropertyOwnerWelcomeEmail({ fullName, email, verificationToken: emailVerificationToken });
    } catch (welcomeEmailError) {
      console.error("Error sending property owner welcome email:", welcomeEmailError);
      // Don't fail registration if email fails
    }

    res.status(201).json({
      message: "Property owner registered successfully. Please check your email to verify your account.",
      owner: {
        id: newOwner._id,
        fullName: newOwner.fullName,
        email: newOwner.email
      }
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error(error);
    res.status(500).json({ message: "Failed to register property owner" });
  }
};

// ===== LOGIN PROPERTY OWNER =====
export const loginOwner = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find owner with role populated
    const owner = await PropertyOwner.findOne({ email }).populate("role");

    if (!owner) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Check if email is verified
    if (!owner.emailVerified) {
      return res.status(401).json({ 
        message: "Please verify your email before logging in. Check your inbox for the verification link." 
      });
    }

    // Check if account is active
    if (owner.status !== "Active") {
      return res.status(401).json({ 
        message: `Your account is ${owner.status}. Please contact administrator.` 
      });
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, owner.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Generate token
    const token = generateToken(owner._id, owner.role.name);

    res.status(200).json({
      message: "Login successful",
      token,
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        role: owner.role.name,
        status: owner.status
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to login" });
  }
};

// ===== VERIFY EMAIL =====
export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;

    const owner = await PropertyOwner.findOne({
      emailVerificationToken: token,
      emailVerificationTokenExpires: { $gt: Date.now() }
    });

    if (!owner) {
      return res.status(400).json({ message: "Invalid or expired verification token" });
    }

    owner.emailVerified = true;
    owner.emailVerificationToken = undefined;
    owner.emailVerificationTokenExpires = undefined;
    await owner.save();

    res.status(200).json({ message: "Email verified successfully" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to verify email" });
  }
};

// ===== RESEND VERIFICATION EMAIL =====
export const resendVerificationEmail = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== "string" || !email.trim()) {
      return res.status(400).json({ message: "Email is required" });
    }
    const owner = await PropertyOwner.findOne({ email: email.trim() });
    if (!owner) {
      return res.status(404).json({ message: "No account found with this email" });
    }
    if (owner.emailVerified) {
      return res.status(400).json({ message: "Email is already verified. You can sign in." });
    }
    const emailVerificationToken = crypto.randomBytes(32).toString("hex");
    const emailVerificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000;
    owner.emailVerificationToken = emailVerificationToken;
    owner.emailVerificationTokenExpires = emailVerificationTokenExpires;
    await owner.save();
    await sendPropertyOwnerVerificationEmail(owner.email, emailVerificationToken, owner.fullName);
    res.status(200).json({ message: "Verification email sent. Please check your inbox." });
  } catch (error) {
    console.error("Resend verification error:", error);
    res.status(500).json({ message: "Failed to resend verification email. Please try again later." });
  }
};

// ===== GET OWNER PROFILE =====
export const getOwnerProfile = async (req, res) => {
  try {
    const owner = await PropertyOwner.findById(req.user.id).populate("role");

    if (!owner) {
      return res.status(404).json({ message: "Owner not found" });
    }

    res.status(200).json({
      message: "Profile retrieved successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        phone: owner.phone,
        role: owner.role.name,
        status: owner.status,
        personalPhoto: owner.personalPhoto,
        idCard: owner.idCard,
        jobType: owner.jobType,
        nationality: owner.nationality,
        address: owner.address,
        gender: owner.gender,
        bankDetails: owner.bankDetails,
        officialDocuments: owner.officialDocuments,
        documentBucket: owner.documentBucket,
        wallet: owner.wallet
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to retrieve profile" });
  }
};

// ===== UPDATE OWNER CREDENTIALS =====
export const updateOwnerCredentials = async (req, res) => {
  try {
    const owner = await PropertyOwner.findById(req.user.id).populate("role");
    
    if (!owner) {
      return res.status(404).json({ message: "Owner not found" });
    }

    const { email, phone, currentPassword, newPassword } = req.body;

    // Verify current password if changing password
    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ message: "Current password is required to change password" });
      }
      const isPasswordValid = await bcrypt.compare(currentPassword, owner.password);
      if (!isPasswordValid) {
        return res.status(401).json({ message: "Current password is incorrect" });
      }
      owner.password = await bcrypt.hash(newPassword, 10);
    }

    // Update email if provided
    if (email && email !== owner.email) {
      // Check if email is already taken
      const existingOwner = await PropertyOwner.findOne({ email });
      if (existingOwner) {
        return res.status(400).json({ message: "Email is already taken" });
      }
      owner.email = email;
      owner.emailVerified = false; // Require re-verification
      // Generate new verification token
      const emailVerificationToken = crypto.randomBytes(32).toString("hex");
      owner.emailVerificationToken = emailVerificationToken;
      owner.emailVerificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000;
      // Send verification email
      try {
        await sendPropertyOwnerVerificationEmail(email, emailVerificationToken, owner.fullName);
      } catch (emailError) {
        console.error("Error sending verification email:", emailError);
      }
    }

    // Update phone if provided
    if (phone) {
      owner.phone = phone;
    }

    await owner.save();

    res.status(200).json({
      message: "Credentials updated successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        phone: owner.phone,
        role: owner.role.name,
        status: owner.status,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to update credentials" });
  }
};

// ===== Update Property Owner Profile =====
export const updateOwnerProfile = async (req, res) => {
  try {
    const owner = await PropertyOwner.findById(req.user.id).populate("role");
    
    if (!owner) {
      return res.status(404).json({ message: "Owner not found" });
    }

    const { jobType, nationality, address, gender } = req.body;
    
    // Parse bankDetails from FormData (it comes as a JSON string)
    let bankDetails = null;
    if (req.body.bankDetails) {
      try {
        bankDetails = typeof req.body.bankDetails === 'string' 
          ? JSON.parse(req.body.bankDetails) 
          : req.body.bankDetails;
      } catch (error) {
        console.error("Error parsing bankDetails:", error);
        bankDetails = null;
      }
    }

    // Update job type
    if (jobType !== undefined) {
      if (jobType === "" || jobType === null) {
        owner.jobType = undefined;
      } else if (["Private Sector", "Government Sector"].includes(jobType)) {
        owner.jobType = jobType;
      }
    }

    // Update nationality
    if (nationality !== undefined) {
      owner.nationality = nationality || undefined;
    }

    // Update address
    if (address !== undefined) {
      owner.address = address || undefined;
    }

    // Update gender
    if (gender !== undefined) {
      if (gender === "" || gender === null) {
        owner.gender = undefined;
      } else if (["Male", "Female"].includes(gender)) {
        owner.gender = gender;
      }
    }

    // Update bank details
    if (bankDetails !== null) {
      owner.bankDetails = bankDetails;
    }

    // Handle personal photo upload
    if (req.files && req.files.personalPhoto && req.files.personalPhoto.length > 0) {
      try {
        // Delete old photo if exists
        if (owner.personalPhoto && owner.personalPhoto.publicId) {
          try {
            await cloudinary.uploader.destroy(owner.personalPhoto.publicId);
          } catch (deleteError) {
            console.error("Error deleting old personal photo:", deleteError);
            // Continue even if deletion fails
          }
        }

        // Upload new personal photo using buffer
        const uploadResult = await uploadToCloudinary(
          req.files.personalPhoto[0].buffer,
          "property_owners/personal-photos",
          {
            originalname: req.files.personalPhoto[0].originalname,
            mimetype: req.files.personalPhoto[0].mimetype
          }
        );

        owner.personalPhoto = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id,
        };
      } catch (uploadError) {
        console.error("Personal photo upload error:", uploadError);
        return res.status(500).json({ message: "Failed to upload personal photo" });
      }
    }

    // Handle ID card upload
    if (req.files && req.files.idCard && req.files.idCard.length > 0) {
      try {
        // Delete old ID card if exists
        if (owner.idCard && owner.idCard.publicId) {
          try {
            await cloudinary.uploader.destroy(owner.idCard.publicId);
          } catch (deleteError) {
            console.error("Error deleting old ID card:", deleteError);
            // Continue even if deletion fails
          }
        }

        // Upload new ID card using buffer
        const uploadResult = await uploadToCloudinary(
          req.files.idCard[0].buffer,
          "property_owners/id-cards",
          {
            originalname: req.files.idCard[0].originalname,
            mimetype: req.files.idCard[0].mimetype
          }
        );

        owner.idCard = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id,
        };
      } catch (uploadError) {
        console.error("ID card upload error:", uploadError);
        return res.status(500).json({ message: "Failed to upload ID card" });
      }
    }

    await owner.save();

    res.status(200).json({
      message: "Profile updated successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        phone: owner.phone,
        role: owner.role.name,
        status: owner.status,
        personalPhoto: owner.personalPhoto,
        idCard: owner.idCard,
        jobType: owner.jobType,
        nationality: owner.nationality,
        address: owner.address,
        gender: owner.gender,
        bankDetails: owner.bankDetails,
      },
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to update profile" });
  }
};

// ===== GET OWNER RESERVATIONS (Calendar View) =====
export const getOwnerReservations = async (req, res) => {
  try {
    const owner = req.user; // From protectOwner middleware

    // Get all properties owned by this owner
    const ownerProperties = await Property.find({ owner: owner.id }).select("_id title");
    
    if (!ownerProperties || ownerProperties.length === 0) {
      return res.status(200).json({
        message: "No properties found for this owner",
        reservations: []
      });
    }

    const propertyIds = ownerProperties.map(p => p._id);

    // Get all reservations for owner's properties
    const reservations = await Reservation.find({
      property: { $in: propertyIds }
    })
    .populate("property", "title shortId")
    .populate("client", "fullName email phone")
    .sort({ checkInDate: 1 })
    .lean();

    // Format reservations for calendar view
    // Property owner can only see guest/client name when status is CheckedIn (during stay, before checkout)
    const formattedReservations = reservations.map(reservation => {
      // Map status to match requirements
      let status = "booked";
      if (reservation.status === "CheckedIn") status = "checked_in";
      else if (reservation.status === "CheckedOut") status = "checked_out";
      else if (reservation.status === "Cancelled" || reservation.status === "Refunded") status = "cancelled";
      else if (reservation.status === "Confirmed") status = "booked";

      const canViewGuestDetails = reservation.status === "CheckedIn";
      const clientName = canViewGuestDetails ? (reservation.client?.fullName || "N/A") : "—";

      return {
        reservation_id: reservation._id.toString(),
        reservation_number: reservation.reservationNumber,
        property_id: reservation.property._id.toString(),
        property_name: reservation.property.title?.en || reservation.property.title || "N/A",
        property_short_id: reservation.property.shortId,
        start_date: reservation.checkInDate,
        end_date: reservation.checkOutDate,
        status: status,
        total_amount: reservation.pricing?.totalAmount || 0,
        insurance_deposit: reservation.pricing?.insurancePrice || 0,
        number_of_guests: reservation.numberOfGuests,
        client_name: clientName,
        created_at: reservation.createdAt
      };
    });

    res.status(200).json({
      message: "Reservations retrieved successfully",
      reservations: formattedReservations
    });
  } catch (error) {
    console.error("Error fetching owner reservations:", error);
    res.status(500).json({ 
      message: "Failed to fetch reservations",
      error: error.message 
    });
  }
};

// ===== GET OWNER WALLET SUMMARY =====
export const getOwnerWallet = async (req, res) => {
  try {
    const owner = req.user; // From protectOwner middleware

    // Get all properties owned by this owner
    const ownerProperties = await Property.find({ owner: owner.id }).select("_id price profitPercentage insurancePrice");
    const propertyIds = ownerProperties.map(p => p._id);

    // Get all reservations for owner's properties
    const reservations = await Reservation.find({
      property: { $in: propertyIds },
      status: { $in: ["Confirmed", "CheckedIn", "CheckedOut"] } // Only count completed bookings
    })
    .populate("property", "price profitPercentage insurancePrice")
    .lean();

    console.log(`[Wallet] Found ${reservations.length} reservations for owner ${owner.id}`);
    console.log(`[Wallet] Property IDs: ${propertyIds.length} properties`);

    // Calculate wallet metrics
    let totalEarnedGross = 0; // Gross total (including platform fees) from CheckedOut
    let pendingBalanceGross = 0; // Gross total from Confirmed/CheckedIn (pending)
    let totalDeductions = 0;
    let platformFees = 0;
    let pendingPlatformFees = 0; // Platform fees from pending reservations

    reservations.forEach(reservation => {
      const property = reservation.property;
      const totalAmount = reservation.pricing?.totalAmount || 0;
      const insurancePrice = reservation.pricing?.insurancePrice || 0;
      const profitPercentage = property?.profitPercentage || 0;

      // Calculate platform fee
      const platformFee = (totalAmount * profitPercentage) / 100;
      const ownerRevenue = totalAmount - platformFee;

      console.log(`[Wallet] Reservation ${reservation._id}: status=${reservation.status}, totalAmount=${totalAmount}, platformFee=${platformFee}, profitPercentage=${profitPercentage}`);

      // Count checked-out reservations as earned (finalized) - goes to available balance
      if (reservation.status === "CheckedOut") {
        // Total Earned = GROSS (total amount including platform fees)
        totalEarnedGross += totalAmount;
        platformFees += platformFee;
        console.log(`[Wallet] Added to gross (checked out): ${totalAmount}, platform fee: ${platformFee}`);
      }
      // Count confirmed/checked-in reservations as pending - separate card
      else if (reservation.status === "Confirmed" || reservation.status === "CheckedIn") {
        pendingBalanceGross += totalAmount;
        pendingPlatformFees += platformFee;
        console.log(`[Wallet] Added to pending: ${totalAmount}, platform fee: ${platformFee}`);
      }

      // Deductions from insurance (if any) - only from checked-out reservations
      if (reservation.status === "CheckedOut" && reservation.checkOut?.additionalCharges) {
        const deduction = Math.min(reservation.checkOut.additionalCharges, insurancePrice);
        totalDeductions += deduction;
        console.log(`[Wallet] Deduction: ${deduction} from reservation ${reservation._id}`);
      }
    });

    console.log(`[Wallet] Final calculations: gross=${totalEarnedGross}, pending=${pendingBalanceGross}, platformFees=${platformFees}, pendingPlatformFees=${pendingPlatformFees}, deductions=${totalDeductions}`);

    // Calculate available balance: NET (gross from checked-out - platform fees - deductions)
    // This represents the actual withdrawable amount
    const availableBalance = Math.max(0, totalEarnedGross - platformFees - totalDeductions);
    
    // Calculate pending balance: NET (gross from pending - platform fees)
    // This will move to available balance when checked out
    const pendingBalance = Math.max(0, pendingBalanceGross - pendingPlatformFees);

    res.status(200).json({
      message: "Wallet summary retrieved successfully",
      wallet: {
        available_balance: availableBalance,
        total_earned: totalEarnedGross, // GROSS (total amount including platform fees from CheckedOut)
        total_deductions: totalDeductions,
        platform_fees: platformFees,
        pending_balance: pendingBalance, // NET pending money (from Confirmed/CheckedIn)
        pending_balance_gross: pendingBalanceGross // GROSS pending money
      }
    });
  } catch (error) {
    console.error("Error fetching owner wallet:", error);
    res.status(500).json({ 
      message: "Failed to fetch wallet summary",
      error: error.message 
    });
  }
};

// ===== GET OWNER RESERVATION DETAILS (Single Reservation Page) =====
export const getOwnerReservationById = async (req, res) => {
  try {
    const owner = req.user;
    const { id } = req.params;

    // Don't use .lean() to ensure nested objects (like checkIn.guests) are properly serialized
    const reservation = await Reservation.findById(id)
      .populate("property", "title shortId owner profitPercentage insurancePrice")
      .populate("client", "fullName email phone");
    
    // Convert to plain object manually to ensure nested arrays are included
    const reservationObj = reservation.toObject ? reservation.toObject() : reservation;

    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    // Enforce owner-only access (reservation.property.owner must match token owner)
    const reservationOwnerId = reservationObj.property?.owner?.toString?.() || reservationObj.property?.owner;
    if (!reservationOwnerId || reservationOwnerId.toString() !== owner.id.toString()) {
      return res.status(403).json({ message: "You are not allowed to view this reservation" });
    }

    // Map status to owner UI statuses
    let status = "booked";
    if (reservationObj.status === "CheckedIn") status = "checked_in";
    else if (reservationObj.status === "CheckedOut") status = "checked_out";
    else if (reservationObj.status === "Cancelled" || reservationObj.status === "Refunded") status = "cancelled";
    else if (reservationObj.status === "Confirmed") status = "booked";

    const totalAmount = reservationObj.pricing?.totalAmount || 0;
    const insuranceDeposit = reservationObj.pricing?.insurancePrice || 0;
    const profitPercentage = reservationObj.property?.profitPercentage || 0;
    const platformFee = (totalAmount * profitPercentage) / 100;
    const ownerRevenueGross = totalAmount - platformFee;

    const additionalCharges = reservationObj.checkOut?.additionalCharges || 0;
    const deductionFromInsurance = additionalCharges > 0 ? Math.min(additionalCharges, insuranceDeposit) : 0;
    const ownerRevenueNet = ownerRevenueGross - deductionFromInsurance;

    // Debug: Log guest information
    console.log("=== Property Owner Reservation Details Debug ===");
    console.log("Reservation ID:", reservationObj._id);
    console.log("Reservation Status:", reservationObj.status);
    console.log("Has checkIn object:", !!reservationObj.checkIn);
    console.log("checkIn:", reservationObj.checkIn);
    console.log("checkIn.guests:", JSON.stringify(reservationObj.checkIn?.guests, null, 2));
    console.log("checkIn.guests type:", typeof reservationObj.checkIn?.guests);
    console.log("checkIn.guests is array:", Array.isArray(reservationObj.checkIn?.guests));
    console.log("checkIn.guests length:", reservationObj.checkIn?.guests?.length);
    if (reservationObj.checkIn?.guests && reservationObj.checkIn.guests.length > 0) {
      console.log("First guest:", reservationObj.checkIn.guests[0]);
    }
    console.log("================================================");

    // Property owner can only view guest name and photo ID when status is CheckedIn (during stay, before checkout).
    // Super Admin uses GET /api/reservations/:id and sees full client/guest details at all times.
    const canViewGuestDetails = reservationObj.status === "CheckedIn";
    const guests = reservationObj.checkIn?.guests || [];
    const guestsArray = Array.isArray(guests) ? guests : [];
    const guestsForOwner = canViewGuestDetails
      ? guestsArray.map((g) => ({ name: g?.name || "", idFrontPhoto: g?.idFrontPhoto || null, idBackPhoto: g?.idBackPhoto || null }))
      : [];

    const clientForOwner = canViewGuestDetails
      ? {
          full_name: reservationObj.client?.fullName || "N/A",
          email: null,
          phone: null,
        }
      : {
          full_name: "—",
          email: null,
          phone: null,
        };

    res.status(200).json({
      message: "Reservation details retrieved successfully",
      reservation: {
        reservation_id: reservationObj._id.toString(),
        reservation_number: reservationObj.reservationNumber,
        status,
        created_at: reservationObj.createdAt,
        property: {
          property_id: reservationObj.property?._id?.toString(),
          property_name: reservationObj.property?.title?.en || reservationObj.property?.title || "N/A",
          property_short_id: reservationObj.property?.shortId,
          profit_percentage: profitPercentage,
          insurance_price: reservationObj.property?.insurancePrice || 0,
        },
        client: clientForOwner,
        booking: {
          check_in_date: reservationObj.checkInDate,
          check_out_date: reservationObj.checkOutDate,
          number_of_guests: reservationObj.numberOfGuests,
        },
        finance: {
          total_amount: totalAmount,
          platform_fee: platformFee,
          owner_revenue_gross: ownerRevenueGross,
          deductions: deductionFromInsurance,
          deductions_description: reservationObj.checkOut?.additionalChargesDescription || "",
          owner_revenue_net: ownerRevenueNet,
          currency: reservation.pricing?.currency || "EGP",
        },
        guests: guestsForOwner,
      },
    });
  } catch (error) {
    console.error("Error fetching owner reservation details:", error);
    res.status(500).json({
      message: "Failed to fetch reservation details",
      error: error.message,
    });
  }
};

// ===== GET OWNER TRANSACTIONS =====
// Transactions are only created by the Financial Team when they add or deduct money
export const getOwnerTransactions = async (req, res) => {
  try {
    const owner = req.user; // From protectOwner middleware
    const { startDate, endDate, propertyId, type, page = 1, limit = 50 } = req.query;

    // Import Transaction model
    let Transaction;
    try {
      Transaction = (await import("../../models/Transaction.js")).default;
    } catch (importError) {
      // If Transaction model doesn't exist yet, return empty array
      return res.status(200).json({
        message: "Transactions retrieved successfully",
        transactions: [],
        total: 0,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: 0
      });
    }

    // Build query for transactions created by financial team
    const query = {
      propertyOwner: owner.id
    };

    // Filter by property if specified
    if (propertyId && propertyId !== "all") {
      query.property = propertyId;
    }

    // Filter by date range if specified
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999); // Include the entire end date
        query.createdAt.$lte = end;
      }
    }

    // Filter by type if specified
    if (type && type !== "all") {
      // Map frontend types to backend types
      const typeMap = {
        "revenue": "credit",
        "fee": "debit",
        "deduction": "debit",
        "payout": "payout",
        "adjustment": "adjustment"
      };
      if (typeMap[type]) {
        query.type = typeMap[type];
      }
    }

    // Get transactions with pagination
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const skip = (pageNum - 1) * limitNum;

    const transactions = await Transaction.find(query)
      .populate("property", "title shortId")
      .populate("reservation", "reservationNumber checkInDate checkOutDate")
      .populate("createdBy", "fullName email")
      .populate("approvedBy", "fullName email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean();

    const total = await Transaction.countDocuments(query);

    // Format transactions for frontend
    const formattedTransactions = transactions.map(transaction => {
      // Map backend type to frontend type
      let frontendType = transaction.type;
      if (transaction.type === "credit") frontendType = "revenue";
      else if (transaction.type === "debit") frontendType = transaction.amount < 0 ? "deduction" : "fee";
      
      return {
        transaction_id: transaction._id.toString(),
        booking_id: transaction.reservation?._id?.toString() || null,
        reservation_number: transaction.reservation?.reservationNumber || null,
        property_name: transaction.property?.title?.en || transaction.property?.title || "N/A",
        property_id: transaction.property?._id?.toString() || null,
        type: frontendType,
        amount: transaction.amount,
        description: transaction.description,
        status: transaction.status,
        created_at: transaction.createdAt,
        created_by: transaction.createdBy?.fullName || "Financial Team",
        approved_by: transaction.approvedBy?.fullName || null,
        approved_at: transaction.approvedAt || null,
        notes: transaction.notes || null,
        reference_number: transaction.referenceNumber || null
      };
    });

    res.status(200).json({
      message: "Transactions retrieved successfully",
      transactions: formattedTransactions,
      total: total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum)
    });
  } catch (error) {
    console.error("Error fetching owner transactions:", error);
    res.status(500).json({
      message: "Failed to fetch transactions",
      error: error.message
    });
  }
};

// ===== PROPERTY CLOSURE REQUEST FUNCTIONS =====

/**
 * Helper function to validate closure request and check constraints
 */
const validateClosureRequest = async (propertyId, startDate, endDate, excludeRequestId = null) => {
  const validationResults = {
    exceedsMaxDaysPerYear: false,
    hasBookingConflicts: false,
    conflictingReservations: [],
    totalClosureDaysThisYear: 0,
    maxDaysPerYear: 20
  };

  const start = new Date(startDate);
  start.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);

  const yearStart = new Date(start.getFullYear(), 0, 1);
  const yearEnd = new Date(start.getFullYear(), 11, 31, 23, 59, 59);

  const query = {
    property: propertyId,
    status: "Approved",
    $or: [
      { startDate: { $gte: yearStart, $lte: yearEnd } },
      { endDate: { $gte: yearStart, $lte: yearEnd } },
      { startDate: { $lte: yearStart }, endDate: { $gte: yearEnd } }
    ]
  };

  if (excludeRequestId) {
    query._id = { $ne: excludeRequestId };
  }

  const approvedClosures = await PropertyClosureRequest.find(query).lean();

  let totalDays = 0;
  approvedClosures.forEach(closure => {
    const closureStart = new Date(closure.startDate);
    closureStart.setHours(0, 0, 0, 0);
    const closureEnd = new Date(closure.endDate);
    closureEnd.setHours(0, 0, 0, 0);
    const effectiveStart = closureStart < yearStart ? yearStart : closureStart;
    const effectiveEnd = closureEnd > yearEnd ? yearEnd : closureEnd;
    if (effectiveStart <= effectiveEnd) {
      totalDays += Math.ceil((effectiveEnd - effectiveStart) / (1000 * 60 * 60 * 24)) + 1;
    }
  });

  const currentRequestStart = start < yearStart ? yearStart : start;
  const currentRequestEnd = end > yearEnd ? yearEnd : end;
  if (currentRequestStart <= currentRequestEnd) {
    totalDays += Math.ceil((currentRequestEnd - currentRequestStart) / (1000 * 60 * 60 * 24)) + 1;
  }

  validationResults.totalClosureDaysThisYear = totalDays;
  if (totalDays > validationResults.maxDaysPerYear) {
    validationResults.exceedsMaxDaysPerYear = true;
  }

  const conflictingReservations = await Reservation.find({
    property: propertyId,
    status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
    $or: [
      {
        checkInDate: { $lt: end },
        checkOutDate: { $gt: start }
      }
    ]
  });

  if (conflictingReservations.length > 0) {
    validationResults.hasBookingConflicts = true;
    validationResults.conflictingReservations = conflictingReservations.map(r => r._id || r);
  }

  return validationResults;
};

/**
 * CREATE PROPERTY CLOSURE REQUEST
 * Property owner can request to close their property for certain days
 */
export const createClosureRequest = async (req, res) => {
  try {
    const owner = req.user;
    const { propertyId, startDate, endDate, reason } = req.body;

    if (!propertyId || !startDate || !endDate) {
      return res.status(400).json({
        message: "Missing required fields: propertyId, startDate, endDate"
      });
    }

    // Verify property belongs to this owner
    const property = await Property.findById(propertyId);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.owner.toString() !== owner.id.toString()) {
      return res.status(403).json({
        message: "You can only request closure for your own properties"
      });
    }

    // Validate dates
    const start = new Date(startDate);
    const end = new Date(endDate);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    if (end < start) {
      return res.status(400).json({
        message: "End date must be on or after start date"
      });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (start < today) {
      return res.status(400).json({
        message: "Closure start date cannot be in the past"
      });
    }

    // Validate closure request constraints (20 days/year total, no bookings)
    const validationResults = await validateClosureRequest(propertyId, start, end);

    if (validationResults.exceedsMaxDaysPerYear) {
      return res.status(400).json({
        message: `Closure request exceeds the maximum of ${validationResults.maxDaysPerYear} days per year. Total closure days this year would be: ${validationResults.totalClosureDaysThisYear} days.`,
        validationResults
      });
    }
    if (validationResults.hasBookingConflicts) {
      return res.status(400).json({
        message: "The requested closure period has existing bookings. Please choose dates with no reservations.",
        validationResults
      });
    }

    // Calculate number of days
    const numberOfDays = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;

    // Create closure request
    const closureRequest = new PropertyClosureRequest({
      property: propertyId,
      propertyOwner: owner.id,
      startDate: start,
      endDate: end,
      numberOfDays,
      reason: reason || "",
      status: "Pending",
      validationResults
    });

    await closureRequest.save();

    await closureRequest.populate([
      { path: "property", select: "title shortId" }
    ]);

    res.status(201).json({
      message: "Closure request created successfully",
      request: closureRequest,
      validationResults
    });
  } catch (error) {
    console.error("Error creating closure request:", error);
    res.status(500).json({
      message: "Failed to create closure request",
      error: error.message
    });
  }
};

/**
 * GET PROPERTY OWNER'S CLOSURE REQUESTS
 * Property owner can view all their closure requests
 */
export const getOwnerClosureRequests = async (req, res) => {
  try {
    const owner = req.user;

    const closureRequests = await PropertyClosureRequest.find({
      propertyOwner: owner.id
    })
      .populate("property", "title shortId")
      .populate("reviewedBy", "fullName email")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Closure requests retrieved successfully",
      requests: closureRequests
    });
  } catch (error) {
    console.error("Error fetching closure requests:", error);
    res.status(500).json({
      message: "Failed to fetch closure requests",
      error: error.message
    });
  }
};

/**
 * CANCEL PROPERTY CLOSURE REQUEST
 * Property owner can cancel their pending closure request
 */
export const cancelClosureRequest = async (req, res) => {
  try {
    const owner = req.user;
    const { id } = req.params;

    const closureRequest = await PropertyClosureRequest.findById(id);
    if (!closureRequest) {
      return res.status(404).json({ message: "Closure request not found" });
    }

    if (closureRequest.propertyOwner.toString() !== owner.id.toString()) {
      return res.status(403).json({
        message: "You can only cancel your own closure requests"
      });
    }

    // Store original status before changing
    const wasApproved = closureRequest.status === "Approved";
    
    if (closureRequest.status !== "Pending" && !wasApproved) {
      return res.status(400).json({
        message: `Cannot cancel a ${closureRequest.status.toLowerCase()} request`
      });
    }

    closureRequest.status = "Cancelled";
    await closureRequest.save();

    // If the closure was approved and then cancelled, restore property status
    if (wasApproved) {
      const property = await Property.findById(closureRequest.property);
      const inClosureStatus = property && (property.status === "OnClosure" || property.status === "Closed");
      if (property && inClosureStatus && property.statusBeforeClosure) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const otherActiveClosures = await PropertyClosureRequest.find({
          property: closureRequest.property,
          status: "Approved",
          _id: { $ne: closureRequest._id },
          startDate: { $lte: today },
          endDate: { $gte: today }
        });

        if (otherActiveClosures.length === 0) {
          property.status = property.statusBeforeClosure;
          property.statusBeforeClosure = undefined;
          await property.save();
        }
      }
    }

    res.status(200).json({
      message: "Closure request cancelled successfully",
      request: closureRequest
    });
  } catch (error) {
    console.error("Error cancelling closure request:", error);
    res.status(500).json({
      message: "Failed to cancel closure request",
      error: error.message
    });
  }
};

/**
 * END CLOSURE EARLY (cut closure days)
 * Property owner can shorten an approved closure so the property returns to available sooner.
 * Updates endDate and numberOfDays; closure day count for the year is recalculated from the new end date.
 */
export const endClosureEarly = async (req, res) => {
  try {
    const owner = req.user;
    const { id } = req.params;
    const { endDate: newEndDateStr } = req.body;

    if (!newEndDateStr) {
      return res.status(400).json({ message: "endDate is required in the request body" });
    }

    const closureRequest = await PropertyClosureRequest.findById(id);
    if (!closureRequest) {
      return res.status(404).json({ message: "Closure request not found" });
    }

    if (closureRequest.propertyOwner.toString() !== owner.id.toString()) {
      return res.status(403).json({ message: "You can only end closure early for your own closure requests" });
    }

    if (closureRequest.status !== "Approved") {
      return res.status(400).json({
        message: `Only approved closures can be ended early. Current status: ${closureRequest.status}`
      });
    }

    const newEnd = new Date(newEndDateStr);
    newEnd.setHours(23, 59, 59, 999);
    const start = new Date(closureRequest.startDate);
    start.setHours(0, 0, 0, 0);
    const currentEnd = new Date(closureRequest.endDate);
    currentEnd.setHours(23, 59, 59, 999);

    if (newEnd < start) {
      return res.status(400).json({
        message: "New end date must be on or after the closure start date"
      });
    }
    if (newEnd > currentEnd) {
      return res.status(400).json({
        message: "New end date must be on or before the current closure end date (use a date to cut/shorten the closure)"
      });
    }

    const newEndDateOnly = new Date(newEnd);
    newEndDateOnly.setHours(0, 0, 0, 0);
    const numberOfDays = Math.ceil((newEndDateOnly - start) / (1000 * 60 * 60 * 24)) + 1;

    closureRequest.endDate = newEndDateOnly;
    closureRequest.numberOfDays = numberOfDays;
    await closureRequest.save();

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const property = await Property.findById(closureRequest.property);
    if (property && (property.status === "OnClosure" || property.status === "Closed") && newEndDateOnly < today) {
      const otherActive = await PropertyClosureRequest.find({
        property: closureRequest.property,
        status: "Approved",
        _id: { $ne: closureRequest._id },
        startDate: { $lte: today },
        endDate: { $gte: today }
      });
      if (otherActive.length === 0) {
        property.status = property.statusBeforeClosure || "Active";
        property.statusBeforeClosure = undefined;
        await property.save();
      }
    }

    await closureRequest.populate([
      { path: "property", select: "title shortId owner status" },
      { path: "propertyOwner", select: "fullName email phone" }
    ]);

    res.status(200).json({
      message: "Closure ended early successfully. Closure days count is updated.",
      request: closureRequest
    });
  } catch (error) {
    console.error("Error ending closure early:", error);
    res.status(500).json({
      message: "Failed to end closure early",
      error: error.message
    });
  }
};

/**
 * GET DRAFT CONTRACT (PDF)
 * Property owner can view/download the draft contract. Proxies PDF from Cloudinary so the client receives the file in one authenticated request.
 */
export const getDraftContract = async (req, res) => {
  try {
    const owner = req.user;
    const { id: propertyId } = req.params;
    const property = await Property.findById(propertyId).select("owner draftContractUrl").lean();
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }
    if (property.owner.toString() !== owner._id.toString()) {
      return res.status(403).json({ message: "You can only access draft contracts for your own properties" });
    }
    if (!property.draftContractUrl || !property.draftContractUrl.trim()) {
      return res.status(404).json({ message: "Draft contract is not available for this property" });
    }
    const pdfResponse = await fetch(property.draftContractUrl);
    if (!pdfResponse.ok) {
      return res.status(502).json({ message: "Failed to fetch draft contract from storage" });
    }
    const arrayBuffer = await pdfResponse.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", 'inline; filename="draft-contract.pdf"');
    res.send(buffer);
  } catch (error) {
    console.error("Error getting draft contract:", error);
    res.status(500).json({
      message: "Failed to get draft contract",
      error: error.message
    });
  }
};

/**
 * CONTRACT RESPONSE (Inspection_Offer)
 * Property owner responds to draft contract: approve, reject, or request meeting.
 * Allowed only when property.status === Inspection_Offer and owner owns the property.
 */
export const submitContractResponse = async (req, res) => {
  try {
    const owner = req.user; // from protectOwner
    const { id: propertyId } = req.params;
    const { response } = req.body;

    const validResponses = ["approved", "rejected", "meeting_requested"];
    if (!response || !validResponses.includes(response)) {
      return res.status(400).json({
        message: "response is required and must be one of: approved, rejected, meeting_requested"
      });
    }

    const property = await Property.findById(propertyId).lean();
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }
    if (property.owner.toString() !== owner._id.toString()) {
      return res.status(403).json({ message: "You can only respond to contracts for your own properties" });
    }
    if (property.status !== "Inspection_Offer") {
      return res.status(400).json({
        message: `Contract response is only allowed when property is in Inspection Offer. Current status: ${property.status}`
      });
    }

    const previousStatus = "Inspection_Offer";
    const updated = await Property.findByIdAndUpdate(
      propertyId,
      {
        contractResponse: response,
        ...(response === "approved" ? { status: "Contracting" } : {})
      },
      { new: true }
    )
      .populate("owner", "fullName email")
      .lean();

    try {
      const { sendStatusChangeEmail } = await import("../../utils/email.js");
      const newStatus = response === "approved" ? "Contracting" : "Inspection_Offer";
      const nextAction = response === "approved"
        ? "Your property is now in Contracting. We will proceed with next steps."
        : response === "meeting_requested"
          ? "Our team will contact you to schedule a meeting."
          : "If you change your mind, please contact our team.";
      await sendStatusChangeEmail(updated, previousStatus, newStatus, nextAction);

      if (response === "meeting_requested") {
        const superAdminEmail = process.env.SUPER_ADMIN_EMAIL;
        if (superAdminEmail) {
          const { sendNotificationEmail, buildHostAEmailHtml, getDisplayTitle, escapeHtml } = await import("../../utils/email.js");
          const dashboardBase = process.env.DASHBOARD_URL || process.env.BASE_URL || process.env.FRONTEND_URL || "";
          const propertyDetailsUrl = dashboardBase ? `${dashboardBase.replace(/\/$/, "")}/admin/properties/${updated._id}` : null;
          const propTitle = getDisplayTitle(updated);
          const bodyHtml = `
      <p style="margin: 0 0 20px; color: #333; font-size: 16px; line-height: 1.5;">A property owner has requested a meeting regarding the draft contract.</p>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Property:</strong> ${escapeHtml(propTitle)}</p>
        <p style="margin: 8px 0;"><strong>Owner:</strong> ${escapeHtml(updated.owner?.fullName || "—")}</p>
        <p style="margin: 8px 0;"><strong>Owner email:</strong> ${updated.owner?.email ? `<a href="mailto:${escapeHtml(updated.owner.email)}" style="color: #D5B577; text-decoration: none;">${escapeHtml(updated.owner.email)}</a>` : "—"}</p>
        <p style="margin: 8px 0;"><strong>Contract response:</strong> Meeting requested</p>
      </div>
      ${propertyDetailsUrl ? `<p style="margin: 24px 0;"><a href="${propertyDetailsUrl}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600;">View Property Details</a></p>` : ""}
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Hosta Global — automated notification</p>
    `;
          const html = buildHostAEmailHtml({ titleSubtitle: "Meeting Requested – Draft Contract", bodyHtml });
          await sendNotificationEmail({
            to: superAdminEmail,
            subject: `Meeting Requested – ${propTitle} – Hosta Global`,
            html
          });
          console.log(`✅ Meeting requested notification sent to super admin: ${superAdminEmail}`);
        }
      }
    } catch (e) {
      console.error("Status change email failed:", e);
    }

    res.status(200).json({
      message: response === "approved"
        ? "Offer approved. Property is now in Contracting."
        : response === "meeting_requested"
          ? "Meeting requested. Our team will contact you."
          : "Offer declined.",
      property: updated
    });
  } catch (error) {
    console.error("Error submitting contract response:", error);
    res.status(500).json({
      message: "Failed to submit contract response",
      error: error.message
    });
  }
};
