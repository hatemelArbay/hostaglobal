import bcrypt from "bcryptjs";
import User from "../../models/User.js";
import cloudinary from "../../config/cloudinary.js";

// ===== Helper: upload file buffer to Cloudinary =====
const uploadToCloudinary = (fileBuffer, folderName = "users") => {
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

// ===== Get User Profile =====
export const getUserProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId).populate("role", "name").select("-password -emailVerificationToken");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        idNumber: user.idNumber,
        photo: user.photo?.url || null,
        idPhoto: user.idPhoto?.url || null,
        phone: user.phone || null,
        companyNumber: user.companyNumber || null,
        relevantPhoneNumbers: user.relevantPhoneNumbers || [],
        address: user.address || null,
        maritalStatus: user.maritalStatus || "Single",
        familyMembersNumber: user.familyMembersNumber || 0,
        personalEmail: user.personalEmail || null,
        nationality: user.nationality || null,
        gender: user.gender || null,
        role: user.role?.name || null,
        isActive: user.isActive,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
      }
    });
  } catch (error) {
    console.error("Get user profile error:", error);
    res.status(500).json({ message: "Failed to fetch profile" });
  }
};

// ===== Update User Profile =====
export const updateUserProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Parse JSON fields from req.body (if sent as JSON string)
    let bodyData = {};
    if (req.body.data) {
      try {
        bodyData = typeof req.body.data === 'string' ? JSON.parse(req.body.data) : req.body.data;
      } catch (e) {
        bodyData = req.body;
      }
    } else {
      bodyData = req.body;
    }

    const {
      fullName,
      phone,
      companyNumber,
      relevantPhoneNumbers,
      address,
      maritalStatus,
      familyMembersNumber,
      personalEmail,
      nationality,
      gender,
      currentPassword,
      newPassword
    } = bodyData;

    // Update changeable fields
    if (fullName !== undefined) user.fullName = fullName;
    if (phone !== undefined) user.phone = phone;
    if (companyNumber !== undefined) user.companyNumber = companyNumber;
    if (relevantPhoneNumbers !== undefined) {
      // Ensure it's an array and limit to 2 numbers
      const phones = Array.isArray(relevantPhoneNumbers) 
        ? relevantPhoneNumbers.slice(0, 2) 
        : relevantPhoneNumbers.split(',').slice(0, 2).map(p => p.trim());
      user.relevantPhoneNumbers = phones;
    }
    if (address !== undefined) user.address = address;
    if (maritalStatus !== undefined) user.maritalStatus = maritalStatus;
    if (familyMembersNumber !== undefined) user.familyMembersNumber = parseInt(familyMembersNumber) || 0;
    if (personalEmail !== undefined) user.personalEmail = personalEmail;
    if (nationality !== undefined) user.nationality = nationality;
    if (gender !== undefined) user.gender = gender;

    // Handle photo upload (mandatory, changeable)
    if (req.files && req.files.photo) {
      try {
        // Delete old photo if exists
        if (user.photo?.publicId) {
          await deleteFromCloudinary(user.photo.publicId);
        }

        // Upload new photo
        const uploadResult = await uploadToCloudinary(req.files.photo[0].buffer, "users/photos");
        user.photo = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id
        };
      } catch (uploadError) {
        console.error("Photo upload error:", uploadError);
        return res.status(500).json({ 
          message: "Failed to upload photo. Please try again." 
        });
      }
    }

    // Handle ID photo upload (PDF)
    if (req.files && req.files.idPhoto) {
      try {
        // Delete old ID photo if exists
        if (user.idPhoto?.publicId) {
          await deleteFromCloudinary(user.idPhoto.publicId);
        }

        // Upload new ID photo
        const uploadResult = await uploadToCloudinary(req.files.idPhoto[0].buffer, "users/id-photos");
        user.idPhoto = {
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

    // Update password if provided
    if (currentPassword && newPassword) {
      if (!user.password) {
        return res.status(400).json({ message: "Password not set for this user" });
      }

      const isMatch = await bcrypt.compare(currentPassword, user.password);
      if (!isMatch) {
        return res.status(400).json({ message: "Current password is incorrect" });
      }

      const hashedPassword = await bcrypt.hash(newPassword, 12);
      user.password = hashedPassword;
    }

    // Ensure required fields are not cleared (e.g. when form sends empty disabled fields)
    if (user.idNumber === undefined || user.idNumber === null || user.idNumber === "") {
      user.idNumber = user.idNumber || user.email || String(user._id);
    }
    if (user.companyNumber === undefined || user.companyNumber === null || user.companyNumber === "") {
      user.companyNumber = user.companyNumber || "";
    }

    await user.save();
    await user.populate("role", "name");

    res.status(200).json({
      message: "Profile updated successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        idNumber: user.idNumber,
        photo: user.photo?.url || null,
        idPhoto: user.idPhoto?.url || null,
        phone: user.phone || null,
        companyNumber: user.companyNumber || null,
        relevantPhoneNumbers: user.relevantPhoneNumbers || [],
        address: user.address || null,
        maritalStatus: user.maritalStatus || "Single",
        familyMembersNumber: user.familyMembersNumber || 0,
        personalEmail: user.personalEmail || null,
        nationality: user.nationality || null,
        gender: user.gender || null,
        role: user.role?.name || null,
        isActive: user.isActive
      }
    });
  } catch (error) {
    console.error("Update user profile error:", error);
    res.status(500).json({ message: "Failed to update profile" });
  }
};

// ===== Legacy endpoint for backward compatibility =====
export const updateUserCredentials = async (req, res) => {
  return updateUserProfile(req, res);
};
