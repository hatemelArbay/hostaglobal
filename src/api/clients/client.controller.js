import Client from "../../models/Client.js";
import Property from "../../models/Property.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import generateToken from "../../utils/generateToken.js";
import { sendClientVerificationEmail } from "../../utils/email.js";
import cloudinary from "../../config/cloudinary.js";

// ===== Helper: upload file buffer to Cloudinary =====
const uploadToCloudinary = (fileBuffer, folderName = "clients/id-photos") => {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Cloudinary upload timeout - upload took too long"));
    }, 30000);

    const uploadOptions = {
      resource_type: "auto",
      folder: folderName
    };

    const stream = cloudinary.uploader.upload_stream(
      uploadOptions,
      (error, result) => {
        clearTimeout(timeout);
        if (error) {
          console.error("Cloudinary upload error:", error);
          return reject(error);
        }
        if (!result) {
          return reject(new Error("Cloudinary upload returned no result"));
        }
        resolve(result);
      }
    );
    
    stream.on('error', (error) => {
      clearTimeout(timeout);
      console.error("Stream error:", error);
      reject(error);
    });
    
    try {
      stream.end(fileBuffer);
    } catch (error) {
      clearTimeout(timeout);
      console.error("Error writing to stream:", error);
      reject(error);
    }
  });
};

// ===== Helper: delete file from Cloudinary =====
const deleteFromCloudinary = async (publicId) => {
  try {
    const result = await cloudinary.uploader.destroy(publicId);
    return result;
  } catch (error) {
    console.error("Cloudinary delete error:", error);
    throw error;
  }
};

// ===== Register Client =====
export const registerClient = async (req, res) => {
  try {
    const {
      email,
      password,
      phone,
      dateOfBirth,
      gender,
      firstName,
      lastName,
      fullName,
      name,
      nationality,
      countryCode
    } = req.body;

    // 1️⃣ Validate required fields (including first name, last name, nationality for client profile)
    if (!email || !password || !phone || !dateOfBirth || !gender) {
      return res.status(400).json({ 
        message: "Email, password, phone, date of birth, and gender are required" 
      });
    }
    if (!firstName || !String(firstName).trim()) {
      return res.status(400).json({ message: "First name is required" });
    }
    if (!lastName || !String(lastName).trim()) {
      return res.status(400).json({ message: "Last name is required" });
    }
    if (!nationality || !String(nationality).trim()) {
      return res.status(400).json({ message: "Nationality is required" });
    }

    // Validate gender
    if (!["Male", "Female"].includes(gender)) {
      return res.status(400).json({ 
        message: "Gender must be either 'Male' or 'Female'" 
      });
    }

    // Validate date of birth
    const dob = new Date(dateOfBirth);
    if (isNaN(dob.getTime())) {
      return res.status(400).json({ 
        message: "Invalid date of birth format" 
      });
    }

    // Check if client already exists
    const existingClient = await Client.findOne({ email: email.toLowerCase() });
    if (existingClient) {
      return res.status(400).json({ message: "Email already registered" });
    }

    // Reject if email is used by staff (User table). Same email may be used as property owner and as client.
    const User = (await import("../../models/User.js")).default;
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: "Email already in use" });
    }

    // Do not check PropertyOwner table — same email can be used for both property owner and client.

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Generate verification token
    const verificationToken = crypto.randomBytes(32).toString("hex");

    // Handle ID photo upload if provided
    let idPhotoData = null;
    if (req.file) {
      try {
        const uploadResult = await uploadToCloudinary(req.file, "clients/id-photos");
        idPhotoData = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id
        };
      } catch (uploadError) {
        console.error("ID photo upload error:", uploadError);
        return res.status(500).json({ 
          message: "Failed to upload ID photo. Please try again." 
        });
      }
    }

    // Build fullName from firstName/lastName or name or fullName
    const resolvedFullName =
      (fullName && fullName.trim()) ||
      (name && name.trim()) ||
      ([firstName, lastName].filter(Boolean).join(" ").trim()) ||
      null;

    // Create client with all signup form values
    const client = await Client.create({
      email: email.toLowerCase().trim(),
      password: hashedPassword,
      phone: phone.trim(),
      countryCode: countryCode ? String(countryCode).trim() : undefined,
      nationality: nationality ? String(nationality).trim() : undefined,
      firstName: firstName ? String(firstName).trim() : undefined,
      lastName: lastName ? String(lastName).trim() : undefined,
      fullName: resolvedFullName || undefined,
      idPhoto: idPhotoData,
      dateOfBirth: dob,
      gender,
      emailVerificationToken: verificationToken,
      emailVerificationTokenExpires: Date.now() + 24 * 60 * 60 * 1000 // 24 hours
    });

    // Send professional verification email (HTML with Verify button and link)
    try {
      await sendClientVerificationEmail(email, verificationToken, resolvedFullName || undefined);
    } catch (emailError) {
      console.error("Email sending error:", emailError);
      // Don't fail registration if email fails, just log it
    }

    res.status(201).json({
      message: "Registration successful. Please verify your email to complete your registration.",
      client: {
        id: client._id,
        email: client.email,
        phone: client.phone,
        gender: client.gender,
        firstName: client.firstName,
        lastName: client.lastName,
        fullName: client.fullName,
        nationality: client.nationality,
        countryCode: client.countryCode
      }
    });

  } catch (error) {
    console.error("Client registration error:", error);
    
    // If client was created but something else failed, clean up
    if (error.code === 11000) {
      return res.status(400).json({ 
        message: "Email or phone number already exists" 
      });
    }

    res.status(500).json({ message: "Registration failed. Please try again." });
  }
};

// ===== Login Client =====
export const loginClient = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    // Find client
    const client = await Client.findOne({ email: email.toLowerCase() });

    if (!client) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Check password
    const isMatch = await bcrypt.compare(password, client.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    // Check if email is verified
    if (!client.emailVerified) {
      return res.status(403).json({
        message: "Please verify your email before logging in. Check your inbox for the verification link."
      });
    }

    // Check if account is active
    if (!client.isActive) {
      return res.status(403).json({ 
        message: "Your account has been deactivated. Please contact support." 
      });
    }

    // Generate token
    const token = generateToken(client);

    res.status(200).json({
      token,
      client: {
        id: client._id,
        email: client.email,
        phone: client.phone,
        gender: client.gender,
        dateOfBirth: client.dateOfBirth,
        idPhoto: client.idPhoto?.url || null,
        firstName: client.firstName,
        lastName: client.lastName,
        fullName: client.fullName,
        nationality: client.nationality,
        countryCode: client.countryCode
      }
    });

  } catch (error) {
    console.error("Client login error:", error);
    res.status(500).json({ message: "Login failed" });
  }
};

// ===== Verify Email =====
export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;

    if (!token) {
      return res.status(400).json({ message: "Verification token is required" });
    }

    const client = await Client.findOne({
      emailVerificationToken: token,
      emailVerificationTokenExpires: { $gt: Date.now() }
    });

    if (!client) {
      return res.status(400).json({ 
        message: "Invalid or expired verification token" 
      });
    }

    // Mark email as verified
    client.emailVerified = true;
    client.emailVerificationToken = undefined;
    client.emailVerificationTokenExpires = undefined;
    await client.save();

    res.status(200).json({
      message: "Email verified successfully. You can now log in."
    });

  } catch (error) {
    console.error("Email verification error:", error);
    res.status(500).json({ message: "Email verification failed" });
  }
};

// ===== Resend Verification Email (Client) =====
export const resendVerificationEmail = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== "string" || !email.trim()) {
      return res.status(400).json({ message: "Email is required" });
    }
    const client = await Client.findOne({ email: email.trim().toLowerCase() });
    if (!client) {
      return res.status(404).json({ message: "No account found with this email" });
    }
    if (client.emailVerified) {
      return res.status(400).json({ message: "Email is already verified. You can sign in." });
    }
    const crypto = await import("crypto");
    const verificationToken = crypto.randomBytes(32).toString("hex");
    client.emailVerificationToken = verificationToken;
    client.emailVerificationTokenExpires = Date.now() + 24 * 60 * 60 * 1000;
    await client.save();
    const fullName = client.fullName || [client.firstName, client.lastName].filter(Boolean).join(" ") || undefined;
    await sendClientVerificationEmail(client.email, verificationToken, fullName);
    res.status(200).json({ message: "Verification email sent. Please check your inbox." });
  } catch (error) {
    console.error("Resend verification error:", error);
    res.status(500).json({ message: "Failed to resend verification email. Please try again later." });
  }
};

// ===== Get Client Profile =====
export const getClientProfile = async (req, res) => {
  try {
    const client = await Client.findById(req.user.id).select("-password -emailVerificationToken -passwordResetToken");

    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    res.status(200).json({
      client: {
        id: client._id,
        email: client.email,
        phone: client.phone,
        gender: client.gender,
        dateOfBirth: client.dateOfBirth,
        idPhoto: client.idPhoto?.url || null,
        firstName: client.firstName,
        lastName: client.lastName,
        fullName: client.fullName,
        nationality: client.nationality,
        countryCode: client.countryCode,
        emailVerified: client.emailVerified,
        isActive: client.isActive,
        createdAt: client.createdAt,
        updatedAt: client.updatedAt
      }
    });

  } catch (error) {
    console.error("Get client profile error:", error);
    res.status(500).json({ message: "Failed to fetch profile" });
  }
};

// ===== Update Client Profile =====
export const updateClientProfile = async (req, res) => {
  try {
    const { phone, dateOfBirth, gender } = req.body;
    const client = await Client.findById(req.user.id);

    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    // Update fields if provided
    if (phone !== undefined) {
      client.phone = phone.trim();
    }

    if (dateOfBirth !== undefined) {
      const dob = new Date(dateOfBirth);
      if (isNaN(dob.getTime())) {
        return res.status(400).json({ message: "Invalid date of birth format" });
      }
      client.dateOfBirth = dob;
    }

    if (gender !== undefined) {
      if (!["Male", "Female"].includes(gender)) {
        return res.status(400).json({ message: "Gender must be either 'Male' or 'Female'" });
      }
      client.gender = gender;
    }

    // Handle ID photo update if provided
    if (req.file) {
      try {
        // Delete old photo if exists
        if (client.idPhoto?.publicId) {
          await deleteFromCloudinary(client.idPhoto.publicId);
        }

        // Upload new photo
        const uploadResult = await uploadToCloudinary(req.file, "clients/id-photos");
        client.idPhoto = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id
        };
      } catch (uploadError) {
        console.error("ID photo upload error:", uploadError);
        return res.status(500).json({ 
          message: "Failed to upload ID photo. Please try again." 
        });
      }
    }

    await client.save();

    res.status(200).json({
      message: "Profile updated successfully",
      client: {
        id: client._id,
        email: client.email,
        phone: client.phone,
        gender: client.gender,
        dateOfBirth: client.dateOfBirth,
        idPhoto: client.idPhoto?.url || null
      }
    });

  } catch (error) {
    console.error("Update client profile error:", error);
    res.status(500).json({ message: "Failed to update profile" });
  }
};

// ===== Change Password =====
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ 
        message: "Current password and new password are required" 
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ 
        message: "New password must be at least 6 characters long" 
      });
    }

    const client = await Client.findById(req.user.id);

    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, client.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect" });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    client.password = hashedPassword;
    await client.save();

    res.status(200).json({ message: "Password changed successfully" });

  } catch (error) {
    console.error("Change password error:", error);
    res.status(500).json({ message: "Failed to change password" });
  }
};

// ===== Get Saved Properties =====
export const getSavedProperties = async (req, res) => {
  try {
    if (req.user.type !== "client") {
      return res.status(403).json({ message: "Only clients can access saved properties" });
    }
    const client = await Client.findById(req.user.id)
      .populate({
        path: "savedProperties",
        select: "title address city propertyType price images buildingImages status rooms bathrooms size shortId"
      })
      .select("savedProperties")
      .lean();

    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    const list = (client.savedProperties || []).filter(Boolean);
    const savedIds = list.map((p) => (p._id || p.id)?.toString?.()).filter(Boolean);
    const properties = list.map((p) => ({ ...p, id: (p._id || p.id)?.toString?.() }));

    res.status(200).json({
      savedPropertyIds: savedIds,
      properties
    });
  } catch (error) {
    console.error("Get saved properties error:", error);
    res.status(500).json({ message: "Failed to fetch saved properties" });
  }
};

// ===== Add Saved Property =====
export const addSavedProperty = async (req, res) => {
  try {
    if (req.user.type !== "client") {
      return res.status(403).json({ message: "Only clients can save properties" });
    }
    const { propertyId } = req.params;
    if (!propertyId) {
      return res.status(400).json({ message: "Property ID is required" });
    }

    const property = await Property.findById(propertyId).select("_id").lean();
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    const client = await Client.findById(req.user.id);
    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    const saved = client.savedProperties || [];
    const idStr = propertyId.toString();
    if (saved.some((id) => id.toString() === idStr)) {
      return res.status(200).json({
        message: "Property already saved",
        savedPropertyIds: saved.map((id) => id.toString())
      });
    }

    saved.push(propertyId);
    client.savedProperties = saved;
    await client.save();

    res.status(200).json({
      message: "Property saved",
      savedPropertyIds: client.savedProperties.map((id) => id.toString())
    });
  } catch (error) {
    console.error("Add saved property error:", error);
    res.status(500).json({ message: "Failed to save property" });
  }
};

// ===== Remove Saved Property =====
export const removeSavedProperty = async (req, res) => {
  try {
    if (req.user.type !== "client") {
      return res.status(403).json({ message: "Only clients can manage saved properties" });
    }
    const { propertyId } = req.params;
    if (!propertyId) {
      return res.status(400).json({ message: "Property ID is required" });
    }

    const client = await Client.findById(req.user.id);
    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    const saved = (client.savedProperties || []).filter((id) => id.toString() !== propertyId.toString());
    client.savedProperties = saved;
    await client.save();

    res.status(200).json({
      message: "Property removed from saved",
      savedPropertyIds: client.savedProperties.map((id) => id.toString())
    });
  } catch (error) {
    console.error("Remove saved property error:", error);
    res.status(500).json({ message: "Failed to remove saved property" });
  }
};
