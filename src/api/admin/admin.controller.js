// src/api/admin/admin.controller.js
import mongoose from "mongoose";
import PropertyOwner from "../../models/PropertyOwner.js";
import Property from "../../models/Property.js";
import User from "../../models/User.js";
import Role from "../../models/Role.js";
import Package from "../../models/Package.js";
import PromoCode from "../../models/PromoCode.js";
import Amenity from "../../models/Amenity.js";
import Criteria from "../../models/Criteria.js";
import PropertyClosureRequest from "../../models/PropertyClosureRequest.js";
import Reservation from "../../models/Reservation.js";
import SystemSettings from "../../models/SystemSettings.js";
import bcrypt from "bcryptjs";
import { sendNotificationEmail, getPropertyLink, sendStatusChangeEmail, buildHostAEmailHtml, getDisplayTitle, getDisplayAddress, getDisplayCity, getDisplayCountry, escapeHtml } from "../../utils/email.js";
import cloudinary from "../../config/cloudinary.js";

/**
 * Upload buffer to Cloudinary with error handling and retry logic
 */
const uploadToCloudinary = async (fileBuffer, folder = "properties/temp", resourceType = "auto", retries = 2) => {
  const uploadOptions = {
    resource_type: resourceType, // "auto" for images/videos, "raw" for PDFs and other documents
    folder: folder,
  };

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await Promise.race([
        new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            uploadOptions,
            (error, result) => {
              if (error) {
                console.error(`Cloudinary upload error (attempt ${attempt + 1}/${retries + 1}):`, error);
                return reject(error);
              }
              if (!result) {
                return reject(new Error("Cloudinary upload returned no result"));
              }
              resolve(result);
            }
          );
          
          stream.on('error', (error) => {
            console.error(`Stream error (attempt ${attempt + 1}/${retries + 1}):`, error);
            reject(error);
          });
          
          try {
            stream.end(fileBuffer);
          } catch (error) {
            console.error("Error writing to stream:", error);
            reject(error);
          }
        }),
        // Timeout promise - reject after 5 minutes
        new Promise((_, reject) => {
          setTimeout(() => {
            reject(new Error("Upload timeout - the file may be too large. Please try again with a smaller file."));
          }, 300000); // 5 minutes
        })
      ]);
    } catch (error) {
      if (attempt === retries) {
        // Last attempt failed
        if (error.message?.includes('timeout') || error.message?.includes('Timeout') || error.name === 'TimeoutError' || error.http_code === 499) {
          throw new Error("Upload timeout. The file may be too large or your connection is slow. Please try again with a smaller file or check your internet connection.");
        }
        throw new Error(`Upload failed after ${retries + 1} attempts: ${error.message || 'Unknown error'}`);
      }
      // Wait before retrying (exponential backoff)
      await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
      console.log(`Retrying upload (attempt ${attempt + 2}/${retries + 1})...`);
    }
  }
};

/**
 * GET ALL PENDING PROPERTY OWNERS
 * Super Admin can view all property owners with pending status
 */
export const getPendingPropertyOwners = async (req, res) => {
  try {
    const pendingOwners = await PropertyOwner.find({ status: "Pending" })
      .populate("role", "name")
      .select("-password -emailVerificationToken -passwordResetToken")
      .sort({ createdAt: -1 });

    res.status(200).json({
      message: "Pending property owners retrieved successfully",
      count: pendingOwners.length,
      owners: pendingOwners
    });
  } catch (error) {
    console.error("Error fetching pending property owners:", error);
    res.status(500).json({ 
      message: "Failed to fetch pending property owners",
      error: error.message 
    });
  }
};

/**
 * GET ALL PROPERTY OWNERS (with filters)
 * Super Admin can view all property owners with optional status filter
 */
export const getAllPropertyOwners = async (req, res) => {
  try {
    const { status } = req.query;
    
    const filter = {};
    if (status) {
      filter.status = status;
    }

    const owners = await PropertyOwner.find(filter)
      .populate("role", "name")
      .select("-password -emailVerificationToken -passwordResetToken")
      .sort({ createdAt: -1 });

    res.status(200).json({
      message: "Property owners retrieved successfully",
      count: owners.length,
      owners
    });
  } catch (error) {
    console.error("Error fetching property owners:", error);
    res.status(500).json({ 
      message: "Failed to fetch property owners",
      error: error.message 
    });
  }
};

/**
 * GET PROPERTY OWNER BY ID
 * Super Admin can view details of a specific property owner
 */
export const getPropertyOwnerById = async (req, res) => {
  try {
    const { id } = req.params;

    const Property = (await import("../../models/Property.js")).default;

    const owner = await PropertyOwner.findById(id)
      .populate("role", "name")
      .select("-password -emailVerificationToken -passwordResetToken");

    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    // Get all properties for this owner
    const properties = await Property.find({ owner: id })
      .populate("assignedInspector", "fullName email")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Property owner retrieved successfully",
      owner: {
        ...owner.toObject(),
        properties: properties || [],
        propertiesCount: properties.length,
      }
    });
  } catch (error) {
    console.error("Error fetching property owner:", error);
    res.status(500).json({ 
      message: "Failed to fetch property owner",
      error: error.message 
    });
  }
};

/**
 * APPROVE PROPERTY OWNER
 * Super Admin approves a property owner account
 */
export const approvePropertyOwner = async (req, res) => {
  try {
    // Super Admin and Admin can approve property owners
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin" && req.user.role !== "Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin and Admin can approve property owners" 
      });
    }

    const { id } = req.params;
    const { notes, type } = req.body || {}; // Optional notes and type from super admin - handle undefined body

    console.log("🔵 Approve Property Owner - Request received:", { 
      id, 
      notes, 
      type,
      body: req.body,
      bodyType: typeof req.body,
      bodyKeys: req.body ? Object.keys(req.body) : []
    });
    console.log("🔵 User making request:", req.user?.email, req.user?.role);

    const owner = await PropertyOwner.findById(id).populate("role", "name");

    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    if (owner.status === "Active") {
      return res.status(400).json({ message: "Property owner is already approved" });
    }

    if (owner.status === "Rejected") {
      return res.status(400).json({ 
        message: "Cannot approve a rejected account. Please contact support." 
      });
    }

    // Update status to Active
    owner.status = "Active";

    // Update notes if provided
    if (notes !== undefined) {
      owner.notes = notes ? notes.trim() : "";
    }

    // Update type if provided and valid
    if (type !== undefined && type !== null) {
      const trimmedType = String(type).trim();
      if (trimmedType === "" || trimmedType === "null" || trimmedType === "undefined") {
        owner.type = "Standard";
      } else if (trimmedType === "Standard" || trimmedType === "VIP") {
        owner.type = trimmedType;
      } else {
        return res.status(400).json({ 
          message: `Invalid type: "${trimmedType}". Must be 'Standard' or 'VIP'` 
        });
      }
    }

    await owner.save();

    // Send approval notification email (do not include account type or admin notes)
    try {
      await sendNotificationEmail({
        to: owner.email,
        subject: "Account Approved - Host Global",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #4CAF50;">Account Approved!</h2>
            <p>Dear ${owner.fullName},</p>
            <p>We are pleased to inform you that your property owner account has been <strong>approved</strong>.</p>
            <p>You can now log in to your account and start adding properties to the platform.</p>
            <p>If you have any questions, please don't hesitate to contact our support team.</p>
            <p>Best regards,<br>Host Global Team</p>
          </div>
        `
      });
      console.log(`✅ Approval email sent to ${owner.email}`);
    } catch (emailError) {
      console.error("Error sending approval email:", emailError);
      // Don't fail the request if email fails
    }

    res.status(200).json({
      message: "Property owner approved successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        status: owner.status
      }
    });
  } catch (error) {
    console.error("Error approving property owner:", error);
    res.status(500).json({ 
      message: "Failed to approve property owner",
      error: error.message 
    });
  }
};

/**
 * REJECT PROPERTY OWNER
 * Super Admin rejects a property owner account
 */
export const rejectPropertyOwner = async (req, res) => {
  try {
    // Only Super Admin can reject property owners
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can reject property owners" 
      });
    }

    const { id } = req.params;
    const { reason } = req.body || {}; // Required reason for rejection - handle undefined body

    console.log("🔴 Reject Property Owner - Request received:", { 
      id, 
      reason,
      body: req.body,
      bodyType: typeof req.body,
      bodyKeys: req.body ? Object.keys(req.body) : []
    });
    console.log("🔴 User making request:", req.user?.email, req.user?.role);

    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({ 
        message: "Rejection reason is required" 
      });
    }

    const owner = await PropertyOwner.findById(id).populate("role", "name");

    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    if (owner.status === "Rejected") {
      return res.status(400).json({ message: "Property owner is already rejected" });
    }

    if (owner.status === "Active") {
      return res.status(400).json({ 
        message: "Cannot reject an active account. Please suspend it instead." 
      });
    }

    // Update status to Rejected
    owner.status = "Rejected";
    await owner.save();

    // Send rejection notification email
    try {
      await sendNotificationEmail({
        to: owner.email,
        subject: "Account Rejection - Host Global",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #f44336;">Account Application Rejected</h2>
            <p>Dear ${owner.fullName},</p>
            <p>We regret to inform you that your property owner account application has been <strong>rejected</strong>.</p>
            <p><strong>Reason for rejection:</strong></p>
            <p style="background-color: #f5f5f5; padding: 15px; border-radius: 5px;">${reason}</p>
            <p>If you believe this is an error or would like to appeal this decision, please contact our support team.</p>
            <p>Best regards,<br>Host Global Team</p>
          </div>
        `
      });
      console.log(`✅ Rejection email sent to ${owner.email}`);
    } catch (emailError) {
      console.error("Error sending rejection email:", emailError);
      // Don't fail the request if email fails
    }

    res.status(200).json({
      message: "Property owner rejected successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        status: owner.status
      }
    });
  } catch (error) {
    console.error("Error rejecting property owner:", error);
    res.status(500).json({ 
      message: "Failed to reject property owner",
      error: error.message 
    });
  }
};

/**
 * UPDATE PROPERTY OWNER (Notes and Type)
 * Admin/Super Admin can update property owner notes and type
 */
export const updatePropertyOwner = async (req, res) => {
  try {
    const { id } = req.params;
    let { notes, type } = req.body;

    // Handle JSON string if body is stringified
    if (typeof req.body === 'string') {
      try {
        const parsed = JSON.parse(req.body);
        notes = parsed.notes;
        type = parsed.type;
      } catch (e) {
        // If parsing fails, use original body
      }
    }

    const owner = await PropertyOwner.findById(id).populate("role", "name");

    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    // Update notes
    if (notes !== undefined) {
      owner.notes = notes ? notes.trim() : "";
    }

    // Update type - ensure it's a valid value
    if (type !== undefined && type !== null) {
      const trimmedType = String(type).trim();
      if (trimmedType === "" || trimmedType === "null" || trimmedType === "undefined") {
        owner.type = "Standard";
      } else if (trimmedType === "Standard" || trimmedType === "VIP") {
        owner.type = trimmedType;
      } else {
        return res.status(400).json({ 
          message: `Invalid type: "${trimmedType}". Must be 'Standard' or 'VIP'` 
        });
      }
    }

    await owner.save();

    // Refresh owner data to ensure we return the latest
    const updatedOwner = await PropertyOwner.findById(id)
      .populate("role", "name")
      .select("-password -emailVerificationToken -passwordResetToken");

    res.status(200).json({
      message: "Property owner updated successfully",
      owner: {
        id: updatedOwner._id,
        fullName: updatedOwner.fullName,
        email: updatedOwner.email,
        phone: updatedOwner.phone,
        status: updatedOwner.status,
        type: updatedOwner.type || "Standard",
        notes: updatedOwner.notes || "",
        emailVerified: updatedOwner.emailVerified,
      },
    });
  } catch (error) {
    console.error("Error updating property owner:", error);
    res.status(500).json({ 
      message: "Failed to update property owner",
      error: error.message 
    });
  }
};

/**
 * SUSPEND PROPERTY OWNER
 * Super Admin suspends an active property owner account
 */
export const suspendPropertyOwner = async (req, res) => {
  try {
    // Super Admin and Admin can suspend property owners
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin" && req.user.role !== "Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin and Admin can suspend property owners" 
      });
    }

    const { id } = req.params;
    const { reason } = req.body || {}; // Optional reason for suspension - handle undefined body

    const owner = await PropertyOwner.findById(id).populate("role", "name");

    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    if (owner.status !== "Active") {
      return res.status(400).json({ 
        message: `Cannot suspend account with status: ${owner.status}. Only active accounts can be suspended.` 
      });
    }

    // Update status to Suspended
    owner.status = "Suspended";
    await owner.save();

    // Send suspension notification email
    try {
      await sendNotificationEmail({
        to: owner.email,
        subject: "Account Suspended - Host Global",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #ff9800;">Account Suspended</h2>
            <p>Dear ${owner.fullName},</p>
            <p>Your property owner account has been <strong>suspended</strong>.</p>
            ${reason ? `<p><strong>Reason:</strong> ${reason}</p>` : ''}
            <p>Your account access has been temporarily restricted. Please contact our support team for more information.</p>
            <p>Best regards,<br>Host Global Team</p>
          </div>
        `
      });
      console.log(`✅ Suspension email sent to ${owner.email}`);
    } catch (emailError) {
      console.error("Error sending suspension email:", emailError);
    }

    res.status(200).json({
      message: "Property owner suspended successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email,
        status: owner.status
      }
    });
  } catch (error) {
    console.error("Error suspending property owner:", error);
    res.status(500).json({ 
      message: "Failed to suspend property owner",
      error: error.message 
    });
  }
};

/**
 * GET ALL PROPERTIES FOR SUPER ADMIN (with filters)
 * Super Admin can view all properties with various filters
 */
export const getAllPropertiesForSuperAdmin = async (req, res) => {
  try {
    const {
      status,
      propertyType,
      city,
      country,
      ownerId,
      inspectorId,
      featured,
      readyForInspector,
      minPrice,
      maxPrice,
      page = 1,
      limit = 20,
      sortBy = "createdAt",
      sortOrder = "desc"
    } = req.query;

    // Build filter object
    const filter = {};

    if (status) {
      // Support comma-separated statuses for grouped filters (e.g. "Inspection,First_Inspection")
      const statusList = status.split(",").map(s => s.trim()).filter(Boolean);
      filter.status = statusList.length > 1 ? { $in: statusList } : statusList[0] || status;
    }

    if (propertyType) {
      filter.propertyType = propertyType.toLowerCase();
    }

    if (city) {
      filter.city = new RegExp(city, "i");
    }

    if (country) {
      filter.country = new RegExp(country, "i");
    }

    if (ownerId) {
      filter.owner = ownerId;
    }

    if (inspectorId) {
      filter.assignedInspector = inspectorId;
    }

    if (featured !== undefined) {
      filter.featured = featured === "true" || featured === true;
    }

    if (readyForInspector === "true") filter.readyForInspector = true;
    if (readyForInspector === "false") filter.readyForInspector = false;

    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = parseFloat(minPrice);
      if (maxPrice) filter.price.$lte = parseFloat(maxPrice);
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Sort
    const sort = {};
    sort[sortBy] = sortOrder === "asc" ? 1 : -1;

    // Execute query
    const [properties, total] = await Promise.all([
      Property.find(filter)
        .populate("owner", "fullName email phone status")
        .populate("assignedInspector", "fullName email")
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Property.countDocuments(filter)
    ]);

    res.status(200).json({
      message: "Properties retrieved successfully",
      count: properties.length,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      properties
    });
  } catch (error) {
    console.error("Error fetching properties:", error);
    res.status(500).json({ 
      message: "Failed to fetch properties",
      error: error.message 
    });
  }
};

/**
 * GET PROPERTIES BY STATUS FOR SUPER ADMIN
 * Super Admin can view properties filtered by status (especially Inspection_Completed for approval)
 */
export const getPropertiesByStatus = async (req, res) => {
  try {
    const { status } = req.params;
    const { page = 1, limit = 20 } = req.query;

    if (!status) {
      return res.status(400).json({ message: "Status parameter is required" });
    }

    const validStatuses = ["Request_Submission", "Pending", "First_Inspection", "Inspection", "Inspection_Offer", "Inspection_Completed", "Contracting", "Preparation", "Second_Inspection", "Second_Inspection_Completed", "Legalization", "Photo_Shooting", "Active", "Approved", "Rejected"];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ 
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` 
      });
    }

    const filter = { status };

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Execute query
    const [properties, total] = await Promise.all([
      Property.find(filter)
        .populate("owner", "fullName email phone status")
        .populate("assignedInspector", "fullName email")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Property.countDocuments(filter)
    ]);

    res.status(200).json({
      message: `Properties with status '${status}' retrieved successfully`,
      status,
      count: properties.length,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      properties
    });
  } catch (error) {
    console.error("Error fetching properties by status:", error);
    res.status(500).json({ 
      message: "Failed to fetch properties",
      error: error.message 
    });
  }
};

/**
 * GET PROPERTY BY ID FOR SUPER ADMIN
 * Super Admin can view detailed information about any property
 */
export const getPropertyByIdForSuperAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    // Validate that id is a valid MongoDB ObjectId
    // This prevents routes like "ready-for-approval" from being treated as IDs
    if (!id || !id.match(/^[0-9a-fA-F]{24}$/)) {
      return res.status(400).json({ 
        message: "Invalid property ID format",
        error: "Property ID must be a valid MongoDB ObjectId" 
      });
    }

    const property = await Property.findById(id)
      .populate("owner", "fullName email phone status")
      .populate("assignedInspector", "fullName email")
      .populate("assignedCheckInOutAgent", "fullName email phone companyNumber relevantPhoneNumbers")
      .lean();

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    res.status(200).json({
      message: "Property retrieved successfully",
      property
    });
  } catch (error) {
    console.error("Error fetching property:", error);
    res.status(500).json({ 
      message: "Failed to fetch property",
      error: error.message 
    });
  }
};

/**
 * GET PROPERTIES READY FOR APPROVAL
 * Super Admin can view all properties that have completed inspection and are ready for approval/rejection
 */
export const getPropertiesReadyForApproval = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;

    const filter = { status: { $in: ["Inspection_Offer", "Inspection_Completed"] } };

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Execute query - sort by inspection completion date (most recent first)
    const [properties, total] = await Promise.all([
      Property.find(filter)
        .populate("owner", "fullName email phone status")
        .populate("assignedInspector", "fullName email")
        .sort({ "inspectionFindings.inspectedAt": -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Property.countDocuments(filter)
    ]);

    res.status(200).json({
      message: "Properties ready for approval retrieved successfully",
      count: properties.length,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      properties
    });
  } catch (error) {
    console.error("Error fetching properties ready for approval:", error);
    res.status(500).json({ 
      message: "Failed to fetch properties",
      error: error.message 
    });
  }
};

/**
 * APPROVE TO INSPECTION OFFER (Correct lifecycle)
 * Super Admin only. Allowed when status = Inspection_Completed.
 * Sets status = Inspection_Offer, contractResponse = "pending", generates draft contract PDF,
 * uploads to Cloudinary, sets draftContractUrl, sends email to owner.
 */
export const approveToInspectionOffer = async (req, res) => {
  try {
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ message: "Forbidden: Only Super Admin can approve to Inspection Offer" });
    }
    const { id } = req.params;
    const property = await Property.findById(id).populate("owner", "fullName email");
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (property.status !== "Inspection_Completed") {
      return res.status(400).json({ message: `Cannot approve to Inspection Offer. Property status is: ${property.status}. Must be Inspection_Completed.` });
    }
    property.status = "Inspection_Offer";
    property.contractResponse = "pending";
    const propTitle = typeof property.title === "object" ? property.title?.en : property.title || "Property";
    const propAddress = typeof property.address === "object" ? property.address?.en : property.address || "";
    const propCity = typeof property.city === "object" ? property.city?.en : property.city || "";
    const propCountry = typeof property.country === "object" ? property.country?.en : property.country || "";
    const { generateDraftContractPdf } = await import("../../utils/draftContractPdf.js");
    const pdfBuffer = await generateDraftContractPdf({
      ownerName: property.owner?.fullName || "",
      ownerEmail: property.owner?.email || "",
      propertyTitle: propTitle,
      propertyAddress: propAddress,
      propertyCity: propCity,
      propertyCountry: propCountry,
      propertyType: property.propertyType || "",
      rooms: property.rooms,
      bathrooms: property.bathrooms,
    });
    const uploadResult = await uploadToCloudinary(pdfBuffer, "draft-contracts", "raw");
    const draftContractUrl = uploadResult?.secure_url || uploadResult?.url;
    if (draftContractUrl) property.draftContractUrl = draftContractUrl;
    await property.save();
    if (property.owner?.email) {
      const propTitleDisplay = getDisplayTitle(property);
      const propertyUrl = getPropertyLink(property._id.toString());
      const linkHtml = propertyUrl
        ? `<p style="margin: 24px 0;"><a href="${propertyUrl}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600;">View Property Details</a></p><p style="color: #666; font-size: 14px;">Or copy: ${escapeHtml(propertyUrl)}</p>`
        : "";
      const bodyHtml = `
        <p style="margin: 0 0 20px; color: #333; font-size: 16px; line-height: 1.5;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
        <p style="margin: 0 0 20px; color: #333; font-size: 16px; line-height: 1.5;">The inspection of your property <strong>${escapeHtml(propTitleDisplay)}</strong> has been approved. Please find the draft rental listing agreement attached for your review.</p>
        <p style="margin: 0 0 20px; color: #333; font-size: 16px; line-height: 1.5;">From your property page you may <strong>Approve</strong>, <strong>Decline</strong>, or <strong>Request a meeting</strong>.</p>
        ${linkHtml}
        <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br>HOSTA Global Team</p>
      `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Inspection Approved – Draft Contract", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: `Draft Contract – ${propTitleDisplay} – HOSTA Global`,
        html,
        attachments: [
          { filename: "Draft-Contract.pdf", content: pdfBuffer, contentType: "application/pdf" },
        ],
      });
      console.log(`✅ Draft contract email sent to ${property.owner.email}`);
      await sendStatusChangeEmail(property, "Inspection_Completed", "Inspection_Offer", "Review the draft contract and Approve, Decline, or Request a meeting from your property page.");
    }
    res.status(200).json({
      message: "Property moved to Inspection Offer. Draft contract generated and sent to owner.",
      property: { id: property._id, status: property.status, draftContractUrl: property.draftContractUrl },
    });
  } catch (error) {
    console.error("Error approving to inspection offer:", error);
    res.status(500).json({ message: "Failed to approve to Inspection Offer", error: error.message });
  }
};

/**
 * APPROVE TO CONTRACTING (legacy/override - prefer owner approval via contract-response)
 * Simple approve at Inspection_Offer: move to Contracting without requiring finance details.
 */
export const approveToContracting = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) {
      return res.status(403).json({ message: "Forbidden: Only Admin and Super Admin can approve properties" });
    }
    const { id } = req.params;
    const property = await Property.findById(id).populate("owner", "fullName email");
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (!["Inspection_Offer", "Inspection_Completed"].includes(property.status)) {
      return res.status(400).json({ message: `Cannot approve. Property status is: ${property.status}. Must be Inspection_Offer or Inspection_Completed.` });
    }
    const previousStatus = property.status;
    property.status = "Contracting";
    await property.save();
    if (property?.owner?.email) {
      await sendStatusChangeEmail(property, previousStatus, "Contracting");
    }
    res.status(200).json({ message: "Property moved to Contracting phase.", property: { id: property._id, status: property.status } });
  } catch (error) {
    console.error("Error approving to contracting:", error);
    res.status(500).json({ message: "Failed to approve property", error: error.message });
  }
};

/** Move to Preparation: allowed when status = Contracting. Only sets status = Preparation. */
export const moveToPreparation = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) return res.status(403).json({ message: "Forbidden" });
    const { id } = req.params;
    const property = await Property.findById(id).populate("owner", "fullName email");
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (property.status !== "Contracting") {
      return res.status(400).json({ message: `Property must be in Contracting. Current status: ${property.status}.` });
    }
    const previousStatus = property.status;
    property.status = "Preparation";
    await property.save();
    await sendStatusChangeEmail(property, previousStatus, "Preparation");
    res.status(200).json({ message: "Property moved to Preparation.", property: { id: property._id, status: property.status } });
  } catch (error) {
    console.error("Error moving to preparation:", error);
    res.status(500).json({ message: "Failed to move to Preparation", error: error.message });
  }
};

/** Move to Legalization: allowed when status = Preparation. Only sets status = Legalization. */
export const moveToLegalization = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) return res.status(403).json({ message: "Forbidden" });
    const { id } = req.params;
    const property = await Property.findById(id).populate("owner", "fullName email");
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (property.status !== "Preparation") {
      return res.status(400).json({ message: `Property must be in Preparation. Current status: ${property.status}.` });
    }
    const previousStatus = property.status;
    property.status = "Legalization";
    await property.save();
    await sendStatusChangeEmail(property, previousStatus, "Legalization");
    res.status(200).json({ message: "Property moved to Legalization.", property: { id: property._id, status: property.status } });
  } catch (error) {
    console.error("Error moving to legalization:", error);
    res.status(500).json({ message: "Failed to move to Legalization", error: error.message });
  }
};

/** Move to Second Inspection: allowed when status = Legalization. Sets status = Second_Inspection and clears inspector/date so Admin must assign a new inspector and new date for the second inspection. */
export const moveToSecondInspection = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) return res.status(403).json({ message: "Forbidden" });
    const { id } = req.params;
    const property = await Property.findById(id).populate("owner", "fullName email");
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (property.status !== "Legalization") {
      return res.status(400).json({ message: `Property must be in Legalization. Current status: ${property.status}.` });
    }
    const previousStatus = property.status;
    property.status = "Second_Inspection";
    property.assignedInspector = undefined;
    property.inspectionDate = undefined;
    property.inspectionLocation = undefined;
    await property.save();
    await sendStatusChangeEmail(property, previousStatus, "Second_Inspection", "Your property is in the inspection queue. An inspector and schedule will be assigned shortly; you will receive an email once scheduled.");
    res.status(200).json({ message: "Property moved to Second Inspection. Assign an inspector and schedule from the Inspections queue.", property: { id: property._id, status: property.status } });
  } catch (error) {
    console.error("Error moving to second inspection:", error);
    res.status(500).json({ message: "Failed to move to Second Inspection", error: error.message });
  }
};

/** Approve second inspection: allowed when status = Second_Inspection_Completed. Only sets status = Photo_Shooting. */
export const approveSecondInspection = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) return res.status(403).json({ message: "Forbidden" });
    const { id } = req.params;
    const property = await Property.findById(id);
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (property.status !== "Second_Inspection_Completed") {
      return res.status(400).json({ message: `Property must be in Second Inspection Completed. Current status: ${property.status}.` });
    }
    property.status = "Photo_Shooting";
    await property.save();
    const populated = await Property.findById(property._id).populate("owner", "fullName email");
    if (populated?.owner?.email) await sendStatusChangeEmail(populated, "Second_Inspection_Completed", "Photo_Shooting", "Photo shooting phase. You will be notified when the property is activated.");
    res.status(200).json({ message: "Property moved to Photo Shooting.", property: { id: property._id, status: property.status } });
  } catch (error) {
    console.error("Error approving second inspection:", error);
    res.status(500).json({ message: "Failed to approve second inspection", error: error.message });
  }
};

/**
 * APPROVE PROPERTY (Set Finance & Move to Preparation)
 * Admin and Super Admin set finance details and move from Contracting to Preparation.
 * Used at last phase before Active (finance modal opens at Preparation/Photo_Shooting or Contracting).
 */
export const approveProperty = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) {
      return res.status(403).json({ 
        message: "Forbidden: Only Admin and Super Admin can approve properties" 
      });
    }

    const { id } = req.params;
    const { price, profitPercentage, insurancePrice, maintenanceCostPercentage, maxGuests, extraFeesPerPerson, earlyCheckInFeePercentage, lateCheckOutFeePercentage, notes, notesEn, notesAr, checkInOutAgentId, expectedReadyDate } = req.body || {};

    // Validate required fields
    if (!price || price <= 0) {
      return res.status(400).json({ 
        message: "Price per night is required and must be greater than 0" 
      });
    }

    if (profitPercentage === undefined || profitPercentage === null || profitPercentage < 0 || profitPercentage > 100) {
      return res.status(400).json({ 
        message: "Profit percentage is required and must be between 0 and 100" 
      });
    }

    // Validate insurance price if provided
    if (insurancePrice !== undefined && insurancePrice !== null && insurancePrice < 0) {
      return res.status(400).json({ 
        message: "Insurance price must be greater than or equal to 0" 
      });
    }

    // Validate maintenance cost percentage if provided
    if (maintenanceCostPercentage !== undefined && maintenanceCostPercentage !== null) {
      if (maintenanceCostPercentage < 0 || maintenanceCostPercentage > 100) {
        return res.status(400).json({ 
          message: "Maintenance cost percentage must be between 0 and 100" 
        });
      }
    }

    // Validate max guests (allowed person number) if provided
    if (maxGuests !== undefined && maxGuests !== null) {
      const n = parseInt(maxGuests, 10);
      if (isNaN(n) || n < 1) {
        return res.status(400).json({ 
          message: "Allowed person number must be at least 1" 
        });
      }
    }

    // Validate extra fees per person if provided
    if (extraFeesPerPerson !== undefined && extraFeesPerPerson !== null) {
      const f = parseFloat(extraFeesPerPerson);
      if (isNaN(f) || f < 0) {
        return res.status(400).json({ 
          message: "Extra fees per person must be 0 or greater" 
        });
      }
    }

    // Validate early check-in fee percentage if provided
    if (earlyCheckInFeePercentage !== undefined && earlyCheckInFeePercentage !== null) {
      const pct = parseFloat(earlyCheckInFeePercentage);
      if (isNaN(pct) || pct < 0 || pct > 100) {
        return res.status(400).json({ 
          message: "Early check-in fee percentage must be between 0 and 100" 
        });
      }
    }

    // Validate late checkout fee percentage if provided
    if (lateCheckOutFeePercentage !== undefined && lateCheckOutFeePercentage !== null) {
      const pct = parseFloat(lateCheckOutFeePercentage);
      if (isNaN(pct) || pct < 0 || pct > 100) {
        return res.status(400).json({ 
          message: "Late checkout fee percentage must be between 0 and 100" 
        });
      }
    }

    // Validate check-in/check-out agent is required
    if (!checkInOutAgentId) {
      return res.status(400).json({ 
        message: "Check-in/check-out agent is required to approve and list a property" 
      });
    }

    // Expected ready date is optional; if provided, validate
    let readyDate = null;
    if (expectedReadyDate) {
      readyDate = new Date(expectedReadyDate);
      if (isNaN(readyDate.getTime())) {
        return res.status(400).json({ message: "Invalid expected ready date format" });
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const readyDateOnly = new Date(readyDate);
      readyDateOnly.setHours(0, 0, 0, 0);
      if (readyDateOnly < today) {
        return res.status(400).json({ message: "Expected ready date must be today or in the future" });
      }
    }

    const property = await Property.findById(id)
      .populate("owner", "fullName email")
      .populate("assignedInspector", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (!["Inspection_Offer", "Inspection_Completed", "Contracting"].includes(property.status)) {
      return res.status(400).json({ 
        message: `Cannot approve property. Current status is: ${property.status}. Property must be in Inspection_Offer, Inspection_Completed, or Contracting status.` 
      });
    }

    // Calculate profit amount
    const profitAmount = (price * profitPercentage) / 100;
    const ownerEarnings = price - profitAmount;

    // Update property with price, profit percentage, insurance price, maintenance cost percentage, and status
    property.price = parseFloat(price);
    property.profitPercentage = parseFloat(profitPercentage);
    if (insurancePrice !== undefined && insurancePrice !== null) {
      property.insurancePrice = parseFloat(insurancePrice);
    }
    if (maintenanceCostPercentage !== undefined && maintenanceCostPercentage !== null) {
      property.maintenanceCostPercentage = parseFloat(maintenanceCostPercentage);
    }
    if (maxGuests !== undefined && maxGuests !== null) {
      property.maxGuests = parseInt(maxGuests, 10);
    }
    if (extraFeesPerPerson !== undefined && extraFeesPerPerson !== null) {
      property.extraFeesPerPerson = parseFloat(extraFeesPerPerson);
    }
    if (earlyCheckInFeePercentage !== undefined && earlyCheckInFeePercentage !== null) {
      property.earlyCheckInFeePercentage = parseFloat(earlyCheckInFeePercentage);
    }
    if (lateCheckOutFeePercentage !== undefined && lateCheckOutFeePercentage !== null) {
      property.lateCheckOutFeePercentage = parseFloat(lateCheckOutFeePercentage);
    }
    
    // Assign check-in/check-out agent (required)
    // Verify the agent exists and has the correct role
    const checkInOutRole = await Role.findOne({ name: "Check-In/Check-Out Agent" });
    if (!checkInOutRole) {
      return res.status(500).json({ 
        message: "Check-In/Check-Out Agent role not found in system" 
      });
    }
    
    const agent = await User.findById(checkInOutAgentId).populate("role");
    if (!agent) {
      return res.status(404).json({ message: "Check-in/check-out agent not found" });
    }
    if (agent.role._id.toString() !== checkInOutRole._id.toString()) {
      return res.status(400).json({ 
        message: "Assigned user must have Check-In/Check-Out Agent role" 
      });
    }
    property.assignedCheckInOutAgent = checkInOutAgentId;
    
    // Set expected ready date (optional) and status to Preparation
    if (readyDate) property.expectedReadyDate = readyDate;
    property.status = "Preparation";
    // Handle multilingual inspection notes
    if (notesEn !== undefined || notesAr !== undefined || (notes && notes.trim())) {
      if (notesEn !== undefined || notesAr !== undefined) {
        property.inspectionNotes = {
          en: notesEn || notes || "",
          ar: notesAr || notes || ""
        };
      } else if (notes && notes.trim()) {
        // If single note provided, try to parse as JSON, otherwise use for both languages
        try {
          const parsed = JSON.parse(notes);
          if (parsed && (parsed.en || parsed.ar)) {
            property.inspectionNotes = {
              en: parsed.en || "",
              ar: parsed.ar || ""
            };
          } else {
            property.inspectionNotes = {
              en: notes.trim(),
              ar: notes.trim()
            };
          }
        } catch (e) {
          property.inspectionNotes = {
            en: notes.trim(),
            ar: notes.trim()
          };
        }
      }
    }
    await property.save();

    // Send approval notification email to property owner
    try {
      const propTitle = getDisplayTitle(property);
      const locationStr = [getDisplayAddress(property), getDisplayCity(property), getDisplayCountry(property)].filter(Boolean).join(", ") || "—";
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">We are pleased to inform you that your property <strong>${escapeHtml(propTitle)}</strong> has been <strong>approved</strong> and is now in the <strong>Preparation Phase</strong>.</p>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Property:</strong> ${escapeHtml(propTitle)}</p>
        <p style="margin: 8px 0;"><strong>Location:</strong> ${escapeHtml(locationStr)}</p>
        <p style="margin: 8px 0;"><strong>Price per night:</strong> <span style="color: #1D2A3B; font-weight: bold;">${escapeHtml(String(price))} EGP</span></p>
        <p style="margin: 8px 0;"><strong>Your earnings per night:</strong> <span style="color: #D5B577; font-weight: bold;">${ownerEarnings.toFixed(2)} EGP</span></p>
        <p style="margin: 8px 0; color: #666; font-size: 14px;">(Platform commission: ${escapeHtml(String(profitPercentage))}%)</p>
      </div>
      <p style="margin: 0 0 20px; color: #555; font-size: 15px; line-height: 1.6;">Your property is in the <strong>Preparation Phase</strong>. Once preparation is complete, it will be activated and available for booking.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Approved", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: "Property Approved - Hosta Global",
        html,
      });
      console.log(`✅ Approval email sent to ${property.owner.email}`);
    } catch (emailError) {
      console.error("Error sending approval email:", emailError);
      // Don't fail the request if email fails
    }

    res.status(200).json({
      message: "Property approved successfully",
      property: {
        id: property._id,
        title: property.title,
        status: property.status,
        price: property.price,
        profitPercentage: property.profitPercentage,
        insurancePrice: property.insurancePrice,
        maintenanceCostPercentage: property.maintenanceCostPercentage,
        maxGuests: property.maxGuests,
        extraFeesPerPerson: property.extraFeesPerPerson,
        earlyCheckInFeePercentage: property.earlyCheckInFeePercentage,
        lateCheckOutFeePercentage: property.lateCheckOutFeePercentage
      }
    });
  } catch (error) {
    console.error("Error approving property:", error);
    res.status(500).json({ 
      message: "Failed to approve property",
      error: error.message 
    });
  }
};

/**
 * ACTIVATE PROPERTY (only from Photo_Shooting, with finance)
 * Super Admin opens Finance Modal from Photo_Shooting; on Save, this endpoint is called with finance data.
 * Updates finance and sets status = Active in one request.
 */
export const activateProperty = async (req, res) => {
  try {
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ message: "Forbidden: Only Super Admin can activate properties" });
    }
    const { id } = req.params;
    const { price, profitPercentage, insurancePrice, maintenanceCostPercentage, maxGuests, extraFeesPerPerson, earlyCheckInFeePercentage, lateCheckOutFeePercentage, notes, notesEn, notesAr, checkInOutAgentId, expectedReadyDate } = req.body || {};

    if (!price || price <= 0) {
      return res.status(400).json({ message: "Price per night is required and must be greater than 0" });
    }
    if (profitPercentage === undefined || profitPercentage === null || profitPercentage < 0 || profitPercentage > 100) {
      return res.status(400).json({ message: "Profit percentage is required and must be between 0 and 100" });
    }
    if (insurancePrice !== undefined && insurancePrice !== null && insurancePrice < 0) {
      return res.status(400).json({ message: "Insurance price must be >= 0" });
    }
    if (maintenanceCostPercentage !== undefined && maintenanceCostPercentage !== null && (maintenanceCostPercentage < 0 || maintenanceCostPercentage > 100)) {
      return res.status(400).json({ message: "Maintenance cost percentage must be between 0 and 100" });
    }
    if (maxGuests !== undefined && maxGuests !== null) {
      const n = parseInt(maxGuests, 10);
      if (isNaN(n) || n < 1) return res.status(400).json({ message: "Allowed person number must be at least 1" });
    }
    if (extraFeesPerPerson !== undefined && extraFeesPerPerson !== null) {
      const f = parseFloat(extraFeesPerPerson);
      if (isNaN(f) || f < 0) return res.status(400).json({ message: "Extra fees per person must be >= 0" });
    }
    if (earlyCheckInFeePercentage !== undefined && earlyCheckInFeePercentage !== null) {
      const pct = parseFloat(earlyCheckInFeePercentage);
      if (isNaN(pct) || pct < 0 || pct > 100) return res.status(400).json({ message: "Early check-in fee percentage must be 0-100" });
    }
    if (lateCheckOutFeePercentage !== undefined && lateCheckOutFeePercentage !== null) {
      const pct = parseFloat(lateCheckOutFeePercentage);
      if (isNaN(pct) || pct < 0 || pct > 100) return res.status(400).json({ message: "Late checkout fee percentage must be 0-100" });
    }
    if (!checkInOutAgentId) {
      return res.status(400).json({ message: "Check-in/check-out agent is required" });
    }
    // Expected ready date is optional; if provided, validate
    let readyDate = null;
    if (expectedReadyDate) {
      readyDate = new Date(expectedReadyDate);
      if (isNaN(readyDate.getTime())) {
        return res.status(400).json({ message: "Invalid expected ready date format" });
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const readyDateOnly = new Date(readyDate);
      readyDateOnly.setHours(0, 0, 0, 0);
      if (readyDateOnly < today) {
        return res.status(400).json({ message: "Expected ready date must be today or in the future" });
      }
    }

    const property = await Property.findById(id)
      .populate("owner", "fullName email")
      .populate("assignedInspector", "fullName email");
    if (!property) return res.status(404).json({ message: "Property not found" });
    if (property.status !== "Photo_Shooting") {
      return res.status(400).json({
        message: `Cannot activate. Property must be in Photo_Shooting. Current status: ${property.status}.`,
      });
    }

    property.price = parseFloat(price);
    property.profitPercentage = parseFloat(profitPercentage);
    if (insurancePrice !== undefined && insurancePrice !== null) property.insurancePrice = parseFloat(insurancePrice);
    if (maintenanceCostPercentage !== undefined && maintenanceCostPercentage !== null) property.maintenanceCostPercentage = parseFloat(maintenanceCostPercentage);
    if (maxGuests !== undefined && maxGuests !== null) property.maxGuests = parseInt(maxGuests, 10);
    if (extraFeesPerPerson !== undefined && extraFeesPerPerson !== null) property.extraFeesPerPerson = parseFloat(extraFeesPerPerson);
    if (earlyCheckInFeePercentage !== undefined && earlyCheckInFeePercentage !== null) property.earlyCheckInFeePercentage = parseFloat(earlyCheckInFeePercentage);
    if (lateCheckOutFeePercentage !== undefined && lateCheckOutFeePercentage !== null) property.lateCheckOutFeePercentage = parseFloat(lateCheckOutFeePercentage);
    if (readyDate) property.expectedReadyDate = readyDate;

    const checkInOutRole = await Role.findOne({ name: "Check-In/Check-Out Agent" });
    if (!checkInOutRole) return res.status(500).json({ message: "Check-In/Check-Out Agent role not found" });
    const agent = await User.findById(checkInOutAgentId).populate("role");
    if (!agent) return res.status(404).json({ message: "Check-in/check-out agent not found" });
    if (agent.role._id.toString() !== checkInOutRole._id.toString()) {
      return res.status(400).json({ message: "Assigned user must have Check-In/Check-Out Agent role" });
    }
    property.assignedCheckInOutAgent = checkInOutAgentId;

    if (notesEn !== undefined || notesAr !== undefined || (notes && notes.trim())) {
      if (notesEn !== undefined || notesAr !== undefined) {
        property.inspectionNotes = { en: notesEn || notes || "", ar: notesAr || notes || "" };
      } else if (notes && notes.trim()) {
        try {
          const parsed = JSON.parse(notes);
          if (parsed && (parsed.en || parsed.ar)) {
            property.inspectionNotes = { en: parsed.en || "", ar: parsed.ar || "" };
          } else {
            property.inspectionNotes = { en: notes.trim(), ar: notes.trim() };
          }
        } catch (e) {
          property.inspectionNotes = { en: notes.trim(), ar: notes.trim() };
        }
      }
    }

    property.status = "Active";
    await property.save();

    const populatedForStatus = await Property.findById(property._id).populate("owner", "fullName email");
    if (populatedForStatus?.owner?.email) await sendStatusChangeEmail(populatedForStatus, "Photo_Shooting", "Active", "Your property is now live and available for booking.");

    try {
      const propTitle = getDisplayTitle(property);
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Your property <strong>${escapeHtml(propTitle)}</strong> is now <strong>active</strong> and available for booking.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Now Active", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: "Property Now Active - Hosta Global",
        html,
      });
      console.log(`✅ Activation email sent to ${property.owner.email}`);
    } catch (emailError) {
      console.error("Error sending activation email:", emailError);
    }

    res.status(200).json({
      message: "Property activated successfully. Property is now available for booking.",
      property: { id: property._id, title: property.title, status: property.status },
    });
  } catch (error) {
    console.error("Error activating property:", error);
    res.status(500).json({ message: "Failed to activate property", error: error.message });
  }
};

/**
 * UPDATE PROPERTY CHECK-IN/CHECK-OUT AGENT
 * Admin and Super Admin can assign or change the check-in/check-out agent for a property
 */
export const updatePropertyCheckInOutAgent = async (req, res) => {
  try {
    const { id } = req.params;
    const { checkInOutAgentId } = req.body;

    if (!checkInOutAgentId) {
      return res.status(400).json({
        message: "checkInOutAgentId is required"
      });
    }

    const property = await Property.findById(id);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Verify the agent exists and has the correct role
    const checkInOutRole = await Role.findOne({ name: "Check-In/Check-Out Agent" });
    if (!checkInOutRole) {
      return res.status(500).json({
        message: "Check-In/Check-Out Agent role not found in system"
      });
    }

    const agent = await User.findById(checkInOutAgentId).populate("role");
    if (!agent) {
      return res.status(404).json({ message: "Check-in/check-out agent not found" });
    }

    if (agent.role._id.toString() !== checkInOutRole._id.toString()) {
      return res.status(400).json({
        message: "Assigned user must have Check-In/Check-Out Agent role"
      });
    }

    // Update the property
    property.assignedCheckInOutAgent = checkInOutAgentId;
    await property.save();

    // Update the reservation table: set assignedCheckInOutAgent to the new agent for ALL future-date reservations for this property.
    // Reservations have an assignedCheckInOutAgent field (User ID); the check-in/check-out agent dashboard filters by this.
    const propertyObjectId = mongoose.Types.ObjectId.isValid(id) ? new mongoose.Types.ObjectId(id) : id;
    const agentObjectId = mongoose.Types.ObjectId.isValid(checkInOutAgentId) ? new mongoose.Types.ObjectId(checkInOutAgentId) : checkInOutAgentId;
    const now = new Date();
    const startOfTodayUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    // Future dates = reservation has not ended yet (checkOutDate >= today) so it includes ongoing stays and all future bookings
    const updateResult = await Reservation.updateMany(
      {
        property: propertyObjectId,
        checkOutDate: { $gte: startOfTodayUTC }
      },
      { $set: { assignedCheckInOutAgent: agentObjectId } }
    );

    // Populate the agent for response
    await property.populate("assignedCheckInOutAgent", "fullName email phone companyNumber");

    res.status(200).json({
      message: "Check-in/check-out agent updated successfully",
      property,
      reservationsUpdated: updateResult.modifiedCount
    });
  } catch (error) {
    console.error("Error updating check-in/check-out agent:", error);
    res.status(500).json({
      message: "Failed to update check-in/check-out agent",
      error: error.message
    });
  }
};

/**
 * UPDATE PROPERTY INSURANCE PRICE
 * Admin can update the insurance price of an approved property
 */
export const updatePropertyInsurancePrice = async (req, res) => {
  try {
    // Admin and Super Admin can update insurance price
    if (req.user.role !== "Admin" && req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Admin and Super Admin can update insurance price" 
      });
    }

    const { id } = req.params;
    const { insurancePrice } = req.body || {};

    // Validate insurance price
    if (insurancePrice === undefined || insurancePrice === null) {
      return res.status(400).json({ 
        message: "Insurance price is required" 
      });
    }

    if (insurancePrice < 0) {
      return res.status(400).json({ 
        message: "Insurance price must be greater than or equal to 0" 
      });
    }

    const property = await Property.findById(id);

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Update insurance price
    property.insurancePrice = parseFloat(insurancePrice);
    await property.save();

    res.status(200).json({
      message: "Insurance price updated successfully",
      property: {
        id: property._id,
        title: property.title,
        insurancePrice: property.insurancePrice
      }
    });
  } catch (error) {
    console.error("Error updating insurance price:", error);
    res.status(500).json({ 
      message: "Failed to update insurance price",
      error: error.message 
    });
  }
};

/**
 * UPDATE PROPERTY DETAILS
 * Admin and Super Admin can update property details
 * Admin cannot update insurancePrice and profitPercentage (Super Admin only)
 */
export const updatePropertyDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin";
    const isSuperAdmin = userRole === "Super_Admin" || userRole === "Super Admin";
    const files = req.files;

    if (!isAdmin && !isSuperAdmin) {
      return res.status(403).json({ 
        message: "Forbidden: Only Admin and Super Admin can update property details" 
      });
    }

    const property = await Property.findById(id);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    const {
      titleEn,
      titleAr,
      descriptionEn,
      descriptionAr,
      propertyType,
      rooms,
      bathrooms,
      size,
      floors,
      floorNumber,
      price,
      profitPercentage,
      insurancePrice,
      maintenanceCostPercentage,
      maxGuests,
      extraFeesPerPerson,
      earlyCheckInFeePercentage,
      lateCheckOutFeePercentage,
      addressEn,
      addressAr,
      cityEn,
      cityAr,
      countryEn,
      countryAr,
      googleMapLink,
      featured,
      discount,
      status,
      amenities: amenitiesRaw,
      // New fields
      buildingAge,
      furnitureAge,
      apartmentsPerFloor,
      balconies,
      currentPropertyState,
      readyForInspector,
      currentRentalProcess,
      currentRentalRevenue,
      preferredInspectionTime,
      tour360Url,
      isInCompound,
      compoundNameEn,
      compoundNameAr,
      compoundFacilities: compoundFacilitiesRaw,
      wifiName,
      wifiPassword,
      electricityMeterType,
      waterMeterType,
      propertyView,
      accessCode,
      landmarkEn,
      landmarkAr,
      criteria: criteriaRaw,
      // Assignment fields
      assignedInspector,
      // Media deletions
      imagesToDelete,
      videosToDelete,
      legalPapersToDelete,
      buildingImagesToDelete,
      officialDocumentsToDelete,
      livingRoomPhotoToDelete,
      roomPhotosToDelete,
      bathroomPhotosToDelete,
      balconyPhotosToDelete,
      propertyOwnerIdToDelete,
      rentalOrOwnershipContractToDelete,
      powerOfAttorneyToDelete,
      roomPhotoKeys,
      bathroomPhotoKeys,
      balconyPhotoKeys
    } = req.body;

    // Parse multilingual fields helper
    // For required fields (title, address), preserve existing values if new value is empty
    // For optional fields (description, city, country), allow empty strings
    const parseMultilingual = (fieldEn, fieldAr, existingField, isRequired = false) => {
      // Only process if at least one field is provided
      if (fieldEn === undefined && fieldAr === undefined) {
        return null; // Don't update if not provided
      }

      // Get existing values as fallback
      const existingEn = existingField?.en || "";
      const existingAr = existingField?.ar || "";
      
      // Process English value
      let newEn;
      if (fieldEn !== undefined) {
        const trimmed = String(fieldEn).trim();
        if (trimmed) {
          newEn = trimmed;
        } else if (isRequired) {
          // For required fields, preserve existing if new is empty
          newEn = existingEn || "";
        } else {
          // For optional fields, allow empty
          newEn = "";
        }
      } else {
        // Not provided, use existing
        newEn = existingEn || "";
      }
      
      // Process Arabic value
      let newAr;
      if (fieldAr !== undefined) {
        const trimmed = String(fieldAr).trim();
        if (trimmed) {
          newAr = trimmed;
        } else if (isRequired) {
          // For required fields, preserve existing if new is empty
          newAr = existingAr || "";
        } else {
          // For optional fields, allow empty
          newAr = "";
        }
      } else {
        // Not provided, use existing
        newAr = existingAr || "";
      }
      
      // For required fields, ensure both en and ar are not empty
      if (isRequired) {
        if (!newEn || newEn.length === 0) {
          if (existingEn && existingEn.length > 0) {
            newEn = existingEn;
          } else {
            throw new Error(`Required field is missing: ${isRequired === true ? 'title' : 'address'} English`);
          }
        }
        if (!newAr || newAr.length === 0) {
          if (existingAr && existingAr.length > 0) {
            newAr = existingAr;
          } else {
            throw new Error(`Required field is missing: ${isRequired === true ? 'title' : 'address'} Arabic`);
          }
        }
      }
      
      return {
        en: newEn,
        ar: newAr
      };
    };

    // Update multilingual fields (title and address are required)
    try {
      const titleMultilingual = parseMultilingual(titleEn, titleAr, property.title, true);
      if (titleMultilingual) property.title = titleMultilingual;
    } catch (error) {
      return res.status(400).json({ 
        message: error.message || "Title validation failed",
        error: error.message 
      });
    }

    try {
      const addressMultilingual = parseMultilingual(addressEn, addressAr, property.address, true);
      if (addressMultilingual) property.address = addressMultilingual;
    } catch (error) {
      return res.status(400).json({ 
        message: error.message || "Address validation failed",
        error: error.message 
      });
    }

    // Optional fields
    const descriptionMultilingual = parseMultilingual(descriptionEn, descriptionAr, property.description, false);
    if (descriptionMultilingual) property.description = descriptionMultilingual;

    const cityMultilingual = parseMultilingual(cityEn, cityAr, property.city, false);
    if (cityMultilingual) property.city = cityMultilingual;

    const countryMultilingual = parseMultilingual(countryEn, countryAr, property.country, false);
    if (countryMultilingual) property.country = countryMultilingual;

    // Update basic fields
    if (propertyType !== undefined) property.propertyType = propertyType.toLowerCase();
    if (rooms !== undefined) property.rooms = parseInt(rooms);
    if (bathrooms !== undefined) property.bathrooms = parseInt(bathrooms);
    if (size !== undefined) property.size = size ? parseFloat(size) : null;
    if (floors !== undefined) property.floors = floors ? parseInt(floors) : null;
    if (floorNumber !== undefined) property.floorNumber = floorNumber ? parseInt(floorNumber) : null;
    if (price !== undefined) property.price = price ? parseFloat(price) : null;
    if (googleMapLink !== undefined) property.googleMapLink = googleMapLink ? String(googleMapLink).trim() : "";
    if (featured !== undefined) {
      // Handle both boolean and string values
      if (typeof featured === "boolean") {
        property.featured = featured;
      } else {
        property.featured = featured === "true" || featured === true;
      }
    }
    if (discount !== undefined) property.discount = discount ? parseFloat(discount) : 0;
    
    // Only Super Admin can update status
    if (isSuperAdmin && status !== undefined) {
      // Use the same enum values as defined in the Property model
      const validStatuses = ["Request_Submission", "Pending", "First_Inspection", "Inspection", "Inspection_Offer", "Inspection_Completed", "Contracting", "Preparation", "Second_Inspection", "Second_Inspection_Completed", "Legalization", "Photo_Shooting", "Active", "Approved", "Rejected", "Disabled", "Suspended", "Maintenance"];
      if (validStatuses.includes(status)) {
        property.status = status;
      } else {
        return res.status(400).json({ 
          message: `Invalid status. Must be one of: ${validStatuses.join(", ")}` 
        });
      }
    }

    // Only Super Admin can update assignedInspector
    if (isSuperAdmin && assignedInspector !== undefined) {
      if (assignedInspector === "" || assignedInspector === null) {
        // Allow removing inspector assignment
        property.assignedInspector = null;
      } else {
        // Verify inspector exists and has Operations role
        const inspector = await User.findById(assignedInspector).populate("role");
        if (!inspector) {
          return res.status(404).json({ message: "Inspector not found" });
        }
        const operationsRole = await Role.findOne({ name: "Operations" });
        if (!operationsRole || inspector.role._id.toString() !== operationsRole._id.toString()) {
          return res.status(400).json({ 
            message: "Assigned user must have Operations role" 
          });
        }
        property.assignedInspector = assignedInspector;
      }
    }

    // Only Super Admin can update insurancePrice, profitPercentage, and maintenanceCostPercentage
    if (isSuperAdmin) {
      if (profitPercentage !== undefined) {
        const profit = parseFloat(profitPercentage);
        if (profit < 0 || profit > 100) {
          return res.status(400).json({ 
            message: "Profit percentage must be between 0 and 100" 
          });
        }
        property.profitPercentage = profit;
      }
      if (maintenanceCostPercentage !== undefined) {
        const mcp = parseFloat(maintenanceCostPercentage);
        if (!isNaN(mcp) && mcp >= 0 && mcp <= 100) {
          property.maintenanceCostPercentage = mcp;
        }
      }
      if (insurancePrice !== undefined) {
        const insurance = parseFloat(insurancePrice);
        if (insurance < 0) {
          return res.status(400).json({ 
            message: "Insurance price must be greater than or equal to 0" 
          });
        }
        property.insurancePrice = insurance;
      }
      if (maxGuests !== undefined) {
        const guests = parseInt(maxGuests, 10);
        if (!isNaN(guests) && guests >= 1) {
          property.maxGuests = guests;
        }
      }
      if (extraFeesPerPerson !== undefined) {
        const extra = parseFloat(extraFeesPerPerson);
        if (!isNaN(extra) && extra >= 0) {
          property.extraFeesPerPerson = extra;
        }
      }
      if (earlyCheckInFeePercentage !== undefined) {
        const pct = parseFloat(earlyCheckInFeePercentage);
        if (!isNaN(pct) && pct >= 0 && pct <= 100) {
          property.earlyCheckInFeePercentage = pct;
        }
      }
      if (lateCheckOutFeePercentage !== undefined) {
        const pct = parseFloat(lateCheckOutFeePercentage);
        if (!isNaN(pct) && pct >= 0 && pct <= 100) {
          property.lateCheckOutFeePercentage = pct;
        }
      }
    }

    // Update amenities
    if (amenitiesRaw !== undefined) {
      let amenities = [];
      if (typeof amenitiesRaw === 'string') {
        try {
          // Try to parse as JSON first (for FormData arrays)
          const parsed = JSON.parse(amenitiesRaw);
          amenities = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          // If not JSON, treat as comma-separated string
          amenities = amenitiesRaw.includes(',') 
            ? amenitiesRaw.split(',').map(a => a.trim()).filter(a => a)
            : [amenitiesRaw.trim()];
        }
      } else if (Array.isArray(amenitiesRaw)) {
        amenities = amenitiesRaw;
      }
      property.amenities = amenities;
    }

    // Update criteria
    if (criteriaRaw !== undefined) {
      let criteria = [];
      if (typeof criteriaRaw === 'string') {
        try {
          const parsed = JSON.parse(criteriaRaw);
          criteria = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          criteria = criteriaRaw.includes(',') 
            ? criteriaRaw.split(',').map(c => c.trim()).filter(c => c)
            : [criteriaRaw.trim()];
        }
      } else if (Array.isArray(criteriaRaw)) {
        criteria = criteriaRaw;
      }
      property.criteria = criteria;
    }

    // Update water meter type
    if (waterMeterType !== undefined) {
      property.waterMeterType = waterMeterType ? String(waterMeterType).trim() : null;
    }

    // Update compound facilities
    if (compoundFacilitiesRaw !== undefined) {
      let compoundFacilities = [];
      if (typeof compoundFacilitiesRaw === 'string') {
        try {
          // Try to parse as JSON first (for FormData arrays)
          const parsed = JSON.parse(compoundFacilitiesRaw);
          compoundFacilities = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          // If not JSON, treat as comma-separated string
          compoundFacilities = compoundFacilitiesRaw.includes(',') 
            ? compoundFacilitiesRaw.split(',').map(f => f.trim()).filter(f => f)
            : [compoundFacilitiesRaw.trim()];
        }
      } else if (Array.isArray(compoundFacilitiesRaw)) {
        compoundFacilities = compoundFacilitiesRaw;
      }
      
      // Ensure all facilities are in multilingual format
      compoundFacilities = compoundFacilities.map(f => {
        if (typeof f === 'object' && (f.en || f.ar)) {
          // Already multilingual, ensure both en and ar exist
          return { en: f.en || f.ar || "", ar: f.ar || f.en || "" };
        } else if (typeof f === 'string') {
          // Convert string to multilingual (use same value for both)
          return { en: f, ar: f };
        }
        return f;
      });
      
      property.compoundFacilities = compoundFacilities;
    }

    // Handle official documents upload (Super Admin only)
    let uploadedOfficialDocuments = null;
    if (isSuperAdmin && files?.officialDocuments && files.officialDocuments.length > 0) {
      console.log(`📄 Starting upload of ${files.officialDocuments.length} official document(s)...`);
      const officialDocuments = [];
      
      for (let i = 0; i < files.officialDocuments.length; i++) {
        const file = files.officialDocuments[i];
        try {
          console.log(`Uploading official document ${i + 1}/${files.officialDocuments.length}:`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Document buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${property.owner}/official-documents`,
            "raw", // Use "raw" for PDF documents
            2, // retries
            {
              originalname: file.originalname,
              mimetype: file.mimetype
            }
          );
          
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          
          // Ensure PDF URL has .pdf extension for proper browser recognition
          let pdfUrl = uploaded.secure_url;
          const isPdf = file.originalname.toLowerCase().endsWith('.pdf');
          if (isPdf) {
            // Check if URL already has .pdf extension
            const urlLower = pdfUrl.toLowerCase();
            const hasPdfExtension = urlLower.includes('.pdf');
            
            if (!hasPdfExtension) {
              // Split URL into base and query parameters
              const [baseUrl, queryParams] = pdfUrl.split('?');
              
              // Reconstruct URL with .pdf extension before query params
              pdfUrl = baseUrl + '.pdf';
              if (queryParams) {
                pdfUrl += '?' + queryParams;
              }
            }
          }
          
          officialDocuments.push(pdfUrl);
          console.log(`✅ Official document uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading official document ${file.originalname}:`, uploadError);
          // Continue with other files even if one fails
        }
      }
      
      // Add new official documents to existing ones (bucket behavior)
      if (officialDocuments.length > 0) {
        uploadedOfficialDocuments = officialDocuments;
        // Append new documents to existing ones instead of replacing
        const existingDocs = property.officialDocuments || [];
        property.officialDocuments = [...existingDocs, ...officialDocuments];
        console.log(`✅ Added ${officialDocuments.length} new official document(s). Total: ${property.officialDocuments.length} document(s)`);
      }
    }

    // Handle official documents deletion (Super Admin only)
    if (isSuperAdmin && officialDocumentsToDelete !== undefined) {
      let officialDocumentsToDeleteArray = officialDocumentsToDelete;
      
      // Parse if string (from FormData)
      if (officialDocumentsToDelete && typeof officialDocumentsToDelete === 'string') {
        try {
          officialDocumentsToDeleteArray = JSON.parse(officialDocumentsToDelete);
        } catch {
          officialDocumentsToDeleteArray = [officialDocumentsToDelete];
        }
      }
      
      // Remove deleted documents from array
      if (officialDocumentsToDeleteArray && Array.isArray(officialDocumentsToDeleteArray) && officialDocumentsToDeleteArray.length > 0) {
        property.officialDocuments = (property.officialDocuments || []).filter(doc => !officialDocumentsToDeleteArray.includes(doc));
        console.log(`✅ Removed ${officialDocumentsToDeleteArray.length} official document(s). Remaining: ${property.officialDocuments.length} document(s)`);
      } else if (officialDocumentsToDelete === null || (Array.isArray(officialDocumentsToDeleteArray) && officialDocumentsToDeleteArray.length === 0)) {
        // If explicitly set to empty array or null, clear all documents
        property.officialDocuments = [];
        console.log(`✅ Cleared all official documents`);
      }
    }

    // Handle living room photo upload
    if (files?.livingRoomPhoto && files.livingRoomPhoto.length > 0) {
      const file = files.livingRoomPhoto[0];
      try {
        console.log(`📸 Uploading living room photo: ${file.originalname}`);
        if (!file.buffer) {
          throw new Error("Living room photo buffer is missing");
        }
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${property.owner}/living-room`
        );
        if (uploaded?.secure_url) {
          property.livingRoomPhoto = uploaded.secure_url;
          console.log(`✅ Living room photo uploaded: ${uploaded.secure_url}`);
        }
      } catch (uploadError) {
        console.error(`❌ Error uploading living room photo:`, uploadError);
      }
    }

    // Handle living room photo deletion
    if (livingRoomPhotoToDelete === true || livingRoomPhotoToDelete === "true") {
      property.livingRoomPhoto = undefined;
    }

    // Handle room photos upload
    if (files?.roomPhotos && files.roomPhotos.length > 0) {
      const roomPhotosArray = [];
      let parsedRoomPhotoKeys = [];
      if (roomPhotoKeys !== undefined && roomPhotoKeys !== null) {
        try {
          parsedRoomPhotoKeys = typeof roomPhotoKeys === 'string' 
            ? JSON.parse(roomPhotoKeys) 
            : (Array.isArray(roomPhotoKeys) ? roomPhotoKeys : [roomPhotoKeys]);
        } catch {
          parsedRoomPhotoKeys = Array.isArray(roomPhotoKeys) ? roomPhotoKeys : [roomPhotoKeys];
        }
      }
      
      for (let i = 0; i < files.roomPhotos.length; i++) {
        const file = files.roomPhotos[i];
        const roomKey = parsedRoomPhotoKeys[i] || `room${i + 1}`;
        const roomNumber = parseInt(roomKey.replace(/\D/g, '')) || (i + 1);
        
        try {
          console.log(`🛏️ Uploading room photo ${i + 1}/${files.roomPhotos.length}: ${file.originalname}`);
          if (!file.buffer) {
            throw new Error("Room photo buffer is missing");
          }
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${property.owner}/rooms`
          );
          if (uploaded?.secure_url) {
            roomPhotosArray.push({
              roomNumber,
              photoUrl: uploaded.secure_url
            });
            console.log(`✅ Room photo uploaded: ${uploaded.secure_url}`);
          }
        } catch (uploadError) {
          console.error(`❌ Error uploading room photo:`, uploadError);
        }
      }
      
      if (roomPhotosArray.length > 0) {
        const existingRoomPhotos = property.roomPhotos || [];
        property.roomPhotos = [...existingRoomPhotos, ...roomPhotosArray];
      }
    }

    // Handle room photos deletion
    if (roomPhotosToDelete && roomPhotosToDelete.length > 0) {
      let roomPhotosToDeleteArray = roomPhotosToDelete;
      if (typeof roomPhotosToDelete === 'string') {
        try {
          roomPhotosToDeleteArray = JSON.parse(roomPhotosToDelete);
        } catch {
          roomPhotosToDeleteArray = [roomPhotosToDelete];
        }
      }
      property.roomPhotos = (property.roomPhotos || []).filter(photo => {
        const photoUrl = typeof photo === 'object' ? photo.photoUrl : photo;
        return !roomPhotosToDeleteArray.includes(photoUrl);
      });
    }

    // Handle bathroom photos upload
    if (files?.bathroomPhotos && files.bathroomPhotos.length > 0) {
      const bathroomPhotosArray = [];
      let parsedBathroomPhotoKeys = [];
      if (bathroomPhotoKeys !== undefined && bathroomPhotoKeys !== null) {
        try {
          parsedBathroomPhotoKeys = typeof bathroomPhotoKeys === 'string' 
            ? JSON.parse(bathroomPhotoKeys) 
            : (Array.isArray(bathroomPhotoKeys) ? bathroomPhotoKeys : [bathroomPhotoKeys]);
        } catch {
          parsedBathroomPhotoKeys = Array.isArray(bathroomPhotoKeys) ? bathroomPhotoKeys : [bathroomPhotoKeys];
        }
      }
      
      for (let i = 0; i < files.bathroomPhotos.length; i++) {
        const file = files.bathroomPhotos[i];
        const bathroomKey = parsedBathroomPhotoKeys[i] || `bathroom${i + 1}`;
        const bathroomNumber = parseInt(bathroomKey.replace(/\D/g, '')) || (i + 1);
        
        try {
          console.log(`🚿 Uploading bathroom photo ${i + 1}/${files.bathroomPhotos.length}: ${file.originalname}`);
          if (!file.buffer) {
            throw new Error("Bathroom photo buffer is missing");
          }
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${property.owner}/bathrooms`
          );
          if (uploaded?.secure_url) {
            bathroomPhotosArray.push({
              bathroomNumber,
              photoUrl: uploaded.secure_url
            });
            console.log(`✅ Bathroom photo uploaded: ${uploaded.secure_url}`);
          }
        } catch (uploadError) {
          console.error(`❌ Error uploading bathroom photo:`, uploadError);
        }
      }
      
      if (bathroomPhotosArray.length > 0) {
        const existingBathroomPhotos = property.bathroomPhotos || [];
        property.bathroomPhotos = [...existingBathroomPhotos, ...bathroomPhotosArray];
      }
    }

    // Handle bathroom photos deletion
    if (bathroomPhotosToDelete && bathroomPhotosToDelete.length > 0) {
      let bathroomPhotosToDeleteArray = bathroomPhotosToDelete;
      if (typeof bathroomPhotosToDelete === 'string') {
        try {
          bathroomPhotosToDeleteArray = JSON.parse(bathroomPhotosToDelete);
        } catch {
          bathroomPhotosToDeleteArray = [bathroomPhotosToDelete];
        }
      }
      property.bathroomPhotos = (property.bathroomPhotos || []).filter(photo => {
        const photoUrl = typeof photo === 'object' ? photo.photoUrl : photo;
        return !bathroomPhotosToDeleteArray.includes(photoUrl);
      });
    }

    // Handle balcony photos upload
    if (files?.balconyPhotos && files.balconyPhotos.length > 0) {
      const balconyPhotosArray = [];
      let parsedBalconyPhotoKeys = [];
      if (balconyPhotoKeys !== undefined && balconyPhotoKeys !== null) {
        try {
          parsedBalconyPhotoKeys = JSON.parse(balconyPhotoKeys);
        } catch {
          parsedBalconyPhotoKeys = typeof balconyPhotoKeys === 'string' ? [balconyPhotoKeys] : [];
        }
      }
      for (let i = 0; i < files.balconyPhotos.length; i++) {
        const file = files.balconyPhotos[i];
        const balconyKey = parsedBalconyPhotoKeys[i] || `balcony${i + 1}`;
        const balconyNumber = parseInt(balconyKey.replace(/\D/g, '')) || (i + 1);
        try {
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${property.owner}/balconies/balcony-${balconyNumber}`,
            "image",
            2,
            { originalname: file.originalname }
          );
          if (uploaded?.secure_url) {
            balconyPhotosArray.push({
              balconyNumber,
              photoUrl: uploaded.secure_url
            });
          }
        } catch (uploadError) {
          console.error(`Error uploading balcony photo ${i + 1}:`, uploadError);
        }
      }
      if (balconyPhotosArray.length > 0) {
        const existingBalconyPhotos = property.balconyPhotos || [];
        property.balconyPhotos = [...existingBalconyPhotos, ...balconyPhotosArray];
      }
    }

    // Handle balcony photos deletion
    if (balconyPhotosToDelete && balconyPhotosToDelete.length > 0) {
      let balconyPhotosToDeleteArray = balconyPhotosToDelete;
      if (typeof balconyPhotosToDelete === 'string') {
        try {
          balconyPhotosToDeleteArray = JSON.parse(balconyPhotosToDelete);
        } catch {
          balconyPhotosToDeleteArray = [balconyPhotosToDelete];
        }
      }
      property.balconyPhotos = (property.balconyPhotos || []).filter(photo => {
        const photoUrl = typeof photo === 'object' ? photo.photoUrl : photo;
        return !balconyPhotosToDeleteArray.includes(photoUrl);
      });
    }

    // Handle property owner ID upload
    if (files?.propertyOwnerId && files.propertyOwnerId.length > 0) {
      const file = files.propertyOwnerId[0];
      try {
        console.log(`📋 Uploading Property Owner ID: ${file.originalname}`);
        if (!file.buffer) {
          throw new Error("Property Owner ID buffer is missing");
        }
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${property.owner}/legal-documents/property-owner-id`,
          "raw",
          2,
          {
            originalname: file.originalname,
            mimetype: file.mimetype
          }
        );
        if (uploaded?.secure_url) {
          let pdfUrl = uploaded.secure_url;
          if (file.originalname.toLowerCase().endsWith('.pdf')) {
            const urlLower = pdfUrl.toLowerCase();
            if (!urlLower.includes('.pdf')) {
              const [baseUrl, queryParams] = pdfUrl.split('?');
              pdfUrl = baseUrl + '.pdf';
              if (queryParams) pdfUrl += '?' + queryParams;
            }
          }
          property.propertyOwnerId = pdfUrl;
          console.log(`✅ Property Owner ID uploaded: ${pdfUrl}`);
        }
      } catch (uploadError) {
        console.error(`❌ Error uploading Property Owner ID:`, uploadError);
      }
    }

    // Handle property owner ID deletion
    if (propertyOwnerIdToDelete === true || propertyOwnerIdToDelete === "true") {
      property.propertyOwnerId = undefined;
    }

    // Handle rental/ownership contract upload
    if (files?.rentalOrOwnershipContract && files.rentalOrOwnershipContract.length > 0) {
      const file = files.rentalOrOwnershipContract[0];
      try {
        console.log(`📋 Uploading Rental/Ownership Contract: ${file.originalname}`);
        if (!file.buffer) {
          throw new Error("Contract buffer is missing");
        }
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${property.owner}/legal-documents/contract`,
          "raw",
          2,
          {
            originalname: file.originalname,
            mimetype: file.mimetype
          }
        );
        if (uploaded?.secure_url) {
          let pdfUrl = uploaded.secure_url;
          if (file.originalname.toLowerCase().endsWith('.pdf')) {
            const urlLower = pdfUrl.toLowerCase();
            if (!urlLower.includes('.pdf')) {
              const [baseUrl, queryParams] = pdfUrl.split('?');
              pdfUrl = baseUrl + '.pdf';
              if (queryParams) pdfUrl += '?' + queryParams;
            }
          }
          property.rentalOrOwnershipContract = pdfUrl;
          console.log(`✅ Rental/Ownership Contract uploaded: ${pdfUrl}`);
        }
      } catch (uploadError) {
        console.error(`❌ Error uploading Contract:`, uploadError);
      }
    }

    // Handle rental/ownership contract deletion
    if (rentalOrOwnershipContractToDelete === true || rentalOrOwnershipContractToDelete === "true") {
      property.rentalOrOwnershipContract = undefined;
    }

    // Handle power of attorney upload
    if (files?.powerOfAttorney && files.powerOfAttorney.length > 0) {
      const file = files.powerOfAttorney[0];
      try {
        console.log(`📋 Uploading Power of Attorney: ${file.originalname}`);
        if (!file.buffer) {
          throw new Error("Power of Attorney buffer is missing");
        }
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${property.owner}/legal-documents/power-of-attorney`,
          "raw",
          2,
          {
            originalname: file.originalname,
            mimetype: file.mimetype
          }
        );
        if (uploaded?.secure_url) {
          let pdfUrl = uploaded.secure_url;
          if (file.originalname.toLowerCase().endsWith('.pdf')) {
            const urlLower = pdfUrl.toLowerCase();
            if (!urlLower.includes('.pdf')) {
              const [baseUrl, queryParams] = pdfUrl.split('?');
              pdfUrl = baseUrl + '.pdf';
              if (queryParams) pdfUrl += '?' + queryParams;
            }
          }
          property.powerOfAttorney = pdfUrl;
          console.log(`✅ Power of Attorney uploaded: ${pdfUrl}`);
        }
      } catch (uploadError) {
        console.error(`❌ Error uploading Power of Attorney:`, uploadError);
      }
    }

    // Handle power of attorney deletion
    if (powerOfAttorneyToDelete === true || powerOfAttorneyToDelete === "true") {
      property.powerOfAttorney = undefined;
    }

    // Preserve existing criteria array structure to avoid validation errors
    // Only validate criteria if they are being updated (which they're not in this endpoint)
    if (property.criteria && Array.isArray(property.criteria)) {
      // Ensure all criteria have required fields, or mark as unmodified
      property.criteria = property.criteria.map(criterion => {
        // If criterion is missing required fields, preserve existing structure
        if (!criterion.name || (!criterion.name.en && !criterion.name.ar)) {
          // If name is a string (legacy format), convert to multilingual
          if (typeof criterion.name === 'string') {
            return {
              ...criterion,
              name: {
                en: criterion.name,
                ar: criterion.name
              }
            };
          }
          // If name object exists but missing en or ar, fill with existing value
          if (criterion.name && typeof criterion.name === 'object') {
            return {
              ...criterion,
              name: {
                en: criterion.name.en || criterion.name.ar || '',
                ar: criterion.name.ar || criterion.name.en || ''
              }
            };
          }
        }
        return criterion;
      });
    }

    // Try to save, and if it fails due to criteria validation, fix criteria and retry
    try {
      await property.save();
    } catch (saveError) {
      // If save fails due to criteria validation, try to fix criteria and save again
      if (saveError.message && saveError.message.includes('criteria')) {
        console.warn('Property criteria validation error, attempting to fix...');
        
        // Reload property to get fresh data
        const freshProperty = await Property.findById(id);
        if (freshProperty && freshProperty.criteria) {
          // Fix incomplete criteria
          freshProperty.criteria = freshProperty.criteria.map(criterion => {
            if (typeof criterion.name === 'string') {
              return {
                ...criterion,
                name: {
                  en: criterion.name,
                  ar: criterion.name
                }
              };
            }
            if (criterion.name && typeof criterion.name === 'object') {
              return {
                ...criterion,
                name: {
                  en: criterion.name.en || criterion.name.ar || '',
                  ar: criterion.name.ar || criterion.name.en || ''
                }
              };
            }
            return criterion;
          });
          
          // Re-apply all the updates we made (using the same logic as above)
          const titleMultilingual = parseMultilingual(titleEn, titleAr, freshProperty.title, true);
          if (titleMultilingual) freshProperty.title = titleMultilingual;
          
          const descriptionMultilingual = parseMultilingual(descriptionEn, descriptionAr, freshProperty.description, false);
          if (descriptionMultilingual) freshProperty.description = descriptionMultilingual;
          
          const addressMultilingual = parseMultilingual(addressEn, addressAr, freshProperty.address, true);
          if (addressMultilingual) freshProperty.address = addressMultilingual;
          
          const cityMultilingual = parseMultilingual(cityEn, cityAr, freshProperty.city, false);
          if (cityMultilingual) freshProperty.city = cityMultilingual;
          
          const countryMultilingual = parseMultilingual(countryEn, countryAr, freshProperty.country, false);
          if (countryMultilingual) freshProperty.country = countryMultilingual;
          
          if (propertyType !== undefined) freshProperty.propertyType = propertyType.toLowerCase();
          if (rooms !== undefined) freshProperty.rooms = parseInt(rooms);
          if (bathrooms !== undefined) freshProperty.bathrooms = parseInt(bathrooms);
          if (size !== undefined) freshProperty.size = size ? parseFloat(size) : null;
          if (floors !== undefined) freshProperty.floors = floors ? parseInt(floors) : null;
          if (floorNumber !== undefined) freshProperty.floorNumber = floorNumber ? parseInt(floorNumber) : null;
          if (price !== undefined) freshProperty.price = price ? parseFloat(price) : null;
          if (googleMapLink !== undefined) freshProperty.googleMapLink = googleMapLink ? String(googleMapLink).trim() : "";
          if (featured !== undefined) {
            if (typeof featured === "boolean") {
              freshProperty.featured = featured;
            } else {
              freshProperty.featured = featured === "true" || featured === true;
            }
          }
          if (discount !== undefined) freshProperty.discount = discount ? parseFloat(discount) : 0;
          if (isSuperAdmin) {
            if (profitPercentage !== undefined) {
              const profit = parseFloat(profitPercentage);
              if (profit >= 0 && profit <= 100) {
                freshProperty.profitPercentage = profit;
              }
            }
            if (insurancePrice !== undefined) {
              const insurance = parseFloat(insurancePrice);
              if (insurance >= 0) {
                freshProperty.insurancePrice = insurance;
              }
            }
            if (maxGuests !== undefined) {
              const guests = parseInt(maxGuests, 10);
              if (!isNaN(guests) && guests >= 1) {
                freshProperty.maxGuests = guests;
              }
            }
            if (extraFeesPerPerson !== undefined) {
              const extra = parseFloat(extraFeesPerPerson);
              if (!isNaN(extra) && extra >= 0) {
                freshProperty.extraFeesPerPerson = extra;
              }
            }
          }
          if (amenitiesRaw !== undefined) {
            let amenities = [];
            if (typeof amenitiesRaw === 'string') {
              try {
                amenities = JSON.parse(amenitiesRaw);
              } catch {
                amenities = amenitiesRaw.includes(',') 
                  ? amenitiesRaw.split(',').map(a => a.trim()).filter(a => a)
                  : [amenitiesRaw.trim()];
              }
            } else if (Array.isArray(amenitiesRaw)) {
              amenities = amenitiesRaw;
            }
            freshProperty.amenities = amenities;
          }

          // Re-apply new fields
          if (buildingAge !== undefined) freshProperty.buildingAge = buildingAge ? parseInt(buildingAge) : null;
          if (furnitureAge !== undefined) freshProperty.furnitureAge = furnitureAge ? parseInt(furnitureAge) : null;
          if (apartmentsPerFloor !== undefined) freshProperty.apartmentsPerFloor = apartmentsPerFloor ? parseInt(apartmentsPerFloor) : null;
          if (balconies !== undefined) freshProperty.balconies = balconies !== "" && balconies != null ? parseInt(balconies) : 0;
          if (currentPropertyState !== undefined) freshProperty.currentPropertyState = currentPropertyState && ["Rented", "Vacant", "Available"].includes(currentPropertyState) ? currentPropertyState : "Available";
          if (readyForInspector !== undefined) freshProperty.readyForInspector = readyForInspector === true || readyForInspector === "true";
          if (currentRentalProcess !== undefined) freshProperty.currentRentalProcess = currentRentalProcess && ["Daily", "Monthly"].includes(currentRentalProcess) ? currentRentalProcess : null;
          if (currentRentalRevenue !== undefined) freshProperty.currentRentalRevenue = currentRentalRevenue !== "" && currentRentalRevenue != null ? parseFloat(currentRentalRevenue) : null;
          if (preferredInspectionTime !== undefined) freshProperty.preferredInspectionTime = preferredInspectionTime ? String(preferredInspectionTime).trim() : null;
          if (tour360Url !== undefined) freshProperty.tour360Url = tour360Url ? String(tour360Url).trim() : "";
          if (isInCompound !== undefined) freshProperty.isInCompound = isInCompound === true || isInCompound === "true";
          if (wifiName !== undefined) freshProperty.wifiName = wifiName ? String(wifiName).trim() : "";
          if (wifiPassword !== undefined) freshProperty.wifiPassword = wifiPassword ? String(wifiPassword).trim() : "";
          if (electricityMeterType !== undefined) freshProperty.electricityMeterType = electricityMeterType ? String(electricityMeterType).trim() : "";
          if (waterMeterType !== undefined) freshProperty.waterMeterType = waterMeterType ? String(waterMeterType).trim() : null;
          if (propertyView !== undefined) freshProperty.propertyView = propertyView ? String(propertyView).trim() : "";
          if (accessCode !== undefined) freshProperty.accessCode = accessCode ? String(accessCode).trim() : "";
          
          // Re-apply criteria
          if (criteriaRaw !== undefined) {
            let criteria = [];
            if (typeof criteriaRaw === 'string') {
              try {
                criteria = JSON.parse(criteriaRaw);
                if (!Array.isArray(criteria)) criteria = [criteria];
              } catch {
                criteria = criteriaRaw.includes(',') 
                  ? criteriaRaw.split(',').map(c => c.trim()).filter(c => c)
                  : [criteriaRaw.trim()];
              }
            } else if (Array.isArray(criteriaRaw)) {
              criteria = criteriaRaw;
            }
            freshProperty.criteria = criteria;
          }

          // Re-apply compound information
          if (compoundNameEn !== undefined || compoundNameAr !== undefined) {
            const compoundNameMultilingual = parseMultilingual(compoundNameEn, compoundNameAr, freshProperty.compoundName, false);
            if (compoundNameMultilingual) freshProperty.compoundName = compoundNameMultilingual;
          }

          // Re-apply landmark
          if (landmarkEn !== undefined || landmarkAr !== undefined) {
            const landmarkMultilingual = parseMultilingual(landmarkEn, landmarkAr, freshProperty.landmark, false);
            if (landmarkMultilingual) freshProperty.landmark = landmarkMultilingual;
          }

          // Re-apply compound facilities
          if (compoundFacilitiesRaw !== undefined) {
            let compoundFacilities = [];
            if (typeof compoundFacilitiesRaw === 'string') {
              try {
                const parsed = JSON.parse(compoundFacilitiesRaw);
                compoundFacilities = Array.isArray(parsed) ? parsed : [parsed];
              } catch {
                compoundFacilities = compoundFacilitiesRaw.includes(',') 
                  ? compoundFacilitiesRaw.split(',').map(f => f.trim()).filter(f => f)
                  : [compoundFacilitiesRaw.trim()];
              }
            } else if (Array.isArray(compoundFacilitiesRaw)) {
              compoundFacilities = compoundFacilitiesRaw;
            }
            freshProperty.compoundFacilities = compoundFacilities;
          }

          // Re-apply media deletions - parse if string (from FormData)
          let imagesToDeleteArray = imagesToDelete;
          let videosToDeleteArray = videosToDelete;
          let legalPapersToDeleteArray = legalPapersToDelete;
          let buildingImagesToDeleteArray = buildingImagesToDelete;
          let officialDocumentsToDeleteArray = officialDocumentsToDelete;

          if (imagesToDelete && typeof imagesToDelete === 'string') {
            try {
              imagesToDeleteArray = JSON.parse(imagesToDelete);
            } catch {
              imagesToDeleteArray = [imagesToDelete];
            }
          }
          if (videosToDelete && typeof videosToDelete === 'string') {
            try {
              videosToDeleteArray = JSON.parse(videosToDelete);
            } catch {
              videosToDeleteArray = [videosToDelete];
            }
          }
          if (legalPapersToDelete && typeof legalPapersToDelete === 'string') {
            try {
              legalPapersToDeleteArray = JSON.parse(legalPapersToDelete);
            } catch {
              legalPapersToDeleteArray = [legalPapersToDelete];
            }
          }
          if (buildingImagesToDelete && typeof buildingImagesToDelete === 'string') {
            try {
              buildingImagesToDeleteArray = JSON.parse(buildingImagesToDelete);
            } catch {
              buildingImagesToDeleteArray = [buildingImagesToDelete];
            }
          }
          if (officialDocumentsToDelete && typeof officialDocumentsToDelete === 'string') {
            try {
              officialDocumentsToDeleteArray = JSON.parse(officialDocumentsToDelete);
            } catch {
              officialDocumentsToDeleteArray = [officialDocumentsToDelete];
            }
          }

          if (imagesToDeleteArray && Array.isArray(imagesToDeleteArray) && imagesToDeleteArray.length > 0) {
            freshProperty.images = (freshProperty.images || []).filter(img => !imagesToDeleteArray.includes(img));
          }
          if (videosToDeleteArray && Array.isArray(videosToDeleteArray) && videosToDeleteArray.length > 0) {
            freshProperty.videos = (freshProperty.videos || []).filter(v => !videosToDeleteArray.includes(v));
          }
          if (legalPapersToDeleteArray && Array.isArray(legalPapersToDeleteArray) && legalPapersToDeleteArray.length > 0) {
            freshProperty.legalPapers = (freshProperty.legalPapers || []).filter(doc => !legalPapersToDeleteArray.includes(doc));
          }
          if (buildingImagesToDeleteArray && Array.isArray(buildingImagesToDeleteArray) && buildingImagesToDeleteArray.length > 0) {
            freshProperty.buildingImages = (freshProperty.buildingImages || []).filter(img => !buildingImagesToDeleteArray.includes(img));
          }
          if (officialDocumentsToDeleteArray && Array.isArray(officialDocumentsToDeleteArray) && officialDocumentsToDeleteArray.length > 0) {
            freshProperty.officialDocuments = (freshProperty.officialDocuments || []).filter(doc => !officialDocumentsToDeleteArray.includes(doc));
          }

          // Re-apply official documents deletion
          if (officialDocumentsToDeleteArray && Array.isArray(officialDocumentsToDeleteArray) && officialDocumentsToDeleteArray.length > 0) {
            freshProperty.officialDocuments = (freshProperty.officialDocuments || []).filter(doc => !officialDocumentsToDeleteArray.includes(doc));
          } else if (officialDocumentsToDelete === null || (Array.isArray(officialDocumentsToDeleteArray) && officialDocumentsToDeleteArray.length === 0)) {
            freshProperty.officialDocuments = [];
          }

          // Re-apply official documents if they were uploaded (append to existing)
          if (uploadedOfficialDocuments && uploadedOfficialDocuments.length > 0) {
            const existingDocs = freshProperty.officialDocuments || [];
            freshProperty.officialDocuments = [...existingDocs, ...uploadedOfficialDocuments];
          }
          
          await freshProperty.save();
          
          return res.status(200).json({
            message: "Property updated successfully (criteria were auto-fixed)",
            property: freshProperty
          });
        }
      }
      // Re-throw if it's not a criteria error or if we couldn't fix it
      throw saveError;
    }

    res.status(200).json({
      message: "Property updated successfully",
      property
    });
  } catch (error) {
    console.error("Error updating property details:", error);
    res.status(500).json({ 
      message: "Failed to update property details",
      error: error.message 
    });
  }
};

/**
 * QUICK UPDATE PROPERTY PRICING
 * Admin and Super Admin can quickly update price, platform percentage, discount, and packages
 */
export const quickUpdatePropertyPricing = async (req, res) => {
  try {
    const { id } = req.params;
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin";
    const isSuperAdmin = userRole === "Super_Admin" || userRole === "Super Admin";

    if (!isAdmin && !isSuperAdmin) {
      return res.status(403).json({ 
        message: "Forbidden: Only Admin and Super Admin can update property pricing" 
      });
    }

    const property = await Property.findById(id);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    const { price, profitPercentage, discount, packages } = req.body;

    // Validate and update price
    if (price !== undefined) {
      const priceValue = parseFloat(price);
      if (isNaN(priceValue) || priceValue < 0) {
        return res.status(400).json({ 
          message: "Price must be a valid number greater than or equal to 0" 
        });
      }
      property.price = priceValue;
    }

    // Only Super Admin can update profitPercentage
    if (profitPercentage !== undefined) {
      if (!isSuperAdmin) {
        return res.status(403).json({ 
          message: "Forbidden: Only Super Admin can update platform percentage" 
        });
      }
      const profitValue = parseFloat(profitPercentage);
      if (isNaN(profitValue) || profitValue < 0 || profitValue > 100) {
        return res.status(400).json({ 
          message: "Platform percentage must be a number between 0 and 100" 
        });
      }
      property.profitPercentage = profitValue;
    }

    // Validate and update discount
    if (discount !== undefined) {
      const discountValue = parseFloat(discount);
      if (isNaN(discountValue) || discountValue < 0 || discountValue > 100) {
        return res.status(400).json({ 
          message: "Discount must be a valid number between 0 and 100" 
        });
      }
      property.discount = discountValue;
    }

    // Validate and update packages
    if (packages !== undefined) {
      if (Array.isArray(packages)) {
        // Validate that all package IDs are valid MongoDB ObjectIds
        const validPackages = packages.filter(pkg => {
          if (typeof pkg === 'string' && pkg.trim() !== '') {
            return mongoose.Types.ObjectId.isValid(pkg.trim());
          }
          return false;
        }).map(pkg => pkg.trim());
        property.packages = validPackages;
      } else if (packages === null || packages === '' || (typeof packages === 'string' && packages.trim() === '')) {
        property.packages = [];
      } else {
        return res.status(400).json({ 
          message: "Packages must be an array of package IDs or null/empty string" 
        });
      }
    }

    // Build update object with only the fields we want to update
    const updateFields = {};
    if (price !== undefined) {
      updateFields.price = property.price;
    }
    if (profitPercentage !== undefined && isSuperAdmin) {
      updateFields.profitPercentage = property.profitPercentage;
    }
    if (discount !== undefined) {
      updateFields.discount = property.discount;
    }
    if (packages !== undefined) {
      updateFields.packages = property.packages;
    }

    // Use findByIdAndUpdate instead of save() to avoid validating the entire document
    // We set runValidators: false because we're only updating pricing fields
    // and we've already validated them above
    const updatedProperty = await Property.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { 
        new: true, // Return the updated document
        runValidators: false, // Skip validation since we've already validated the pricing fields
        context: 'query' // Use query context
      }
    )
      .populate("owner", "fullName email phone status")
      .populate("assignedInspector", "fullName email")
      .populate("packages", "name price packageType selectedDates");

    if (!updatedProperty) {
      return res.status(404).json({ message: "Property not found" });
    }

    res.status(200).json({
      message: "Property pricing updated successfully",
      property: updatedProperty
    });
  } catch (error) {
    console.error("Error updating property pricing:", error);
    res.status(500).json({ 
      message: "Failed to update property pricing",
      error: error.message 
    });
  }
};

/**
 * REJECT PROPERTY (After Inspection)
 * Admin and Super Admin can reject a property after inspection
 */
export const rejectProperty = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) {
      return res.status(403).json({ 
        message: "Forbidden: Only Admin and Super Admin can reject properties after inspection" 
      });
    }

    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({ 
        message: "Rejection reason is required" 
      });
    }

    const property = await Property.findById(id)
      .populate("owner", "fullName email")
      .populate("assignedInspector", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (!["Inspection_Offer", "Inspection_Completed", "Second_Inspection_Completed"].includes(property.status)) {
      return res.status(400).json({ 
        message: `Cannot reject property. Current status is: ${property.status}. Property must be in Inspection Offer, Inspection Completed, or Second Inspection Completed status.` 
      });
    }

    // Update status to Rejected using findByIdAndUpdate to avoid full validation
    const updateData = { 
      status: "Rejected",
      inspectionNotes: {
        en: reason,
        ar: reason
      }
    };
    await Property.findByIdAndUpdate(id, updateData, { new: true, runValidators: false });

    // Send rejection notification email to property owner
    const isSecondInspectionRejection = property.status === "Second_Inspection_Completed";
    try {
      const propTitle = getDisplayTitle(property);
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">We regret to inform you that your property <strong>${escapeHtml(propTitle)}</strong> has been <strong>rejected</strong>${isSecondInspectionRejection ? " after the second inspection review" : ""}.</p>
      <p style="margin: 0 0 8px;"><strong>Reason for rejection:</strong></p>
      <p style="margin: 0 0 20px; background-color: #f5f5f5; padding: 15px; border-radius: 8px;">${escapeHtml(reason)}</p>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">If you believe this is an error or would like to appeal, please contact our support team.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: isSecondInspectionRejection ? "Second Inspection Rejected" : "Property Application Rejected", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: isSecondInspectionRejection ? "Second Inspection Rejected - Hosta Global" : "Property Rejection - Hosta Global",
        html,
      });
      console.log(`✅ Rejection email sent to ${property.owner.email}`);
    } catch (emailError) {
      console.error("Error sending rejection email:", emailError);
    }

    res.status(200).json({
      message: "Property rejected successfully",
      property: {
        id: property._id,
        title: property.title,
        status: property.status
      }
    });
  } catch (error) {
    console.error("Error rejecting property:", error);
    res.status(500).json({ 
      message: "Failed to reject property",
      error: error.message 
    });
  }
};

/**
 * SEND MISSING ITEMS EMAIL
 * Admin/Super Admin sends email to property owner with PDF attachment containing:
 * - Items with quantity and price (e.g. AC 2 - 2000 EGP)
 * - Expected date apartment ready for renting
 * - Expected date from approval to listing phase
 * - Income projection (price/day, occupancy, company %, booking % → income per year/month/day)
 */
export const sendMissingItemsEmail = async (req, res) => {
  try {
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) {
      return res.status(403).json({ 
        message: "Forbidden: Only Admin and Super Admin can send missing items email" 
      });
    }

    const { id } = req.params;
    const {
      items,
      expectedDate,
      expectedDateApprovalToListing,
      customMessage,
      pricePerDay,
      occupancyRate,
      companyPercentage,
      bookingWebsitePercentage,
    } = req.body || {};

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ 
        message: "At least one missing item with name and price is required" 
      });
    }

    const property = await Property.findById(id)
      .populate("owner", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (!["Inspection_Offer", "Inspection_Completed", "Second_Inspection_Completed"].includes(property.status)) {
      return res.status(400).json({ 
        message: `Cannot send missing items email. Property status is: ${property.status}` 
      });
    }

    const validItems = items
      .filter(i => i && (i.name || i.item))
      .map(i => ({
        name: (i.name || i.item || "").trim(),
        quantity: i.quantity != null ? parseInt(i.quantity, 10) : 1,
        price: parseFloat(i.price) || 0,
      }))
      .filter(i => i.name);

    if (validItems.length === 0) {
      return res.status(400).json({ 
        message: "At least one valid item with name is required" 
      });
    }

    const propTitleMissing = getDisplayTitle(property);
    const { generateMissingItemsPdf } = await import("../../utils/missingItemsPdf.js");
    const pdfBuffer = await generateMissingItemsPdf({
      ownerName: property.owner?.fullName || "",
      propertyTitle: propTitleMissing,
      items: validItems,
      expectedDate: expectedDate || null,
      expectedDateApprovalToListing: expectedDateApprovalToListing || null,
      customMessage: customMessage?.trim() || undefined,
      pricePerDay: parseFloat(pricePerDay) || 0,
      occupancyRate: parseFloat(occupancyRate) || 0,
      companyPercentage: parseFloat(companyPercentage) || 0,
      bookingWebsitePercentage: parseFloat(bookingWebsitePercentage) || 0,
    });

    const totalAmount = validItems.reduce((sum, i) => sum + i.price, 0);
    const itemsListHtml = validItems
      .map(i => {
        const displayName = i.quantity !== 1 ? `${i.name} (x${i.quantity})` : i.name;
        return `<tr><td style="padding: 8px; border-bottom: 1px solid #eee;">${escapeHtml(displayName)}</td><td style="padding: 8px; border-bottom: 1px solid #eee; text-align: right;">${i.price.toLocaleString()} EGP</td></tr>`;
      })
      .join("");

    const missingBodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner?.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Following the inspection of your property <strong>${escapeHtml(propTitleMissing)}</strong>, we found items that need to be addressed.</p>
      <p style="margin: 0 0 12px;">Please find the complete details in the attached PDF, which includes:</p>
      <ul style="margin: 0 0 20px; padding-left: 20px;">
        <li>Missing items list with quantities and prices</li>
        <li>Expected dates for your apartment to be ready for renting</li>
        <li>Income projection statistics (if applicable)</li>
      </ul>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">Please complete these items to proceed with the approval of your property listing.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
    const html = buildHostAEmailHtml({ titleSubtitle: "Missing Items - Action Required", bodyHtml: missingBodyHtml });

    await sendNotificationEmail({
      to: property.owner.email,
      subject: `Missing Items - ${propTitleMissing} - Hosta Global`,
      html,
      attachments: [
        {
          filename: `Missing-Items-${propTitleMissing.replace(/[^a-zA-Z0-9-_]/g, "-")}.pdf`,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });

    res.status(200).json({
      message: "Missing items email sent successfully to property owner (with PDF attachment)",
      propertyId: property._id
    });
  } catch (error) {
    console.error("Error sending missing items email:", error);
    res.status(500).json({ 
      message: "Failed to send missing items email",
      error: error.message 
    });
  }
};

/**
 * SUSPEND PROPERTY
 * Super Admin suspends an approved property
 */
export const suspendProperty = async (req, res) => {
  try {
    // Only Super Admin can suspend properties
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can suspend properties" 
      });
    }

    const { id } = req.params;
    const { reason } = req.body || {}; // Optional reason for suspension

    const property = await Property.findById(id)
      .populate("owner", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.status === "Suspended") {
      return res.status(400).json({ 
        message: "Property is already suspended" 
      });
    }

    if (property.status !== "Approved") {
      return res.status(400).json({ 
        message: `Cannot suspend property with status: ${property.status}. Only approved properties can be suspended.` 
      });
    }

    // Update status to Suspended using findByIdAndUpdate to avoid full validation
    const updateData = { status: "Suspended" };
    if (reason) {
      // inspectionNotes is multilingual, store reason in both languages
      updateData.inspectionNotes = {
        en: reason,
        ar: reason
      };
    }
    await Property.findByIdAndUpdate(id, updateData, { new: true, runValidators: false });

    // Send suspension notification email to property owner
    try {
      const propTitle = getDisplayTitle(property);
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Your property <strong>${escapeHtml(propTitle)}</strong> has been <strong>suspended</strong>.</p>
      ${reason ? `<p style="margin: 0 0 12px;"><strong>Reason:</strong> ${escapeHtml(reason)}</p>` : ""}
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">Your property has been temporarily removed from listings. Please contact our support team for more information.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Suspended", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: "Property Suspended - Hosta Global",
        html,
      });
      console.log(`✅ Suspension email sent to ${property.owner.email}`);
    } catch (emailError) {
      console.error("Error sending suspension email:", emailError);
    }

    res.status(200).json({
      message: "Property suspended successfully",
      property: {
        id: property._id,
        title: property.title,
        status: property.status
      }
    });
  } catch (error) {
    console.error("Error suspending property:", error);
    res.status(500).json({ 
      message: "Failed to suspend property",
      error: error.message 
    });
  }
};

/**
 * SET PROPERTY MAINTENANCE
 * Super Admin sets a property to maintenance mode
 */
export const setPropertyMaintenance = async (req, res) => {
  try {
    // Only Super Admin can set properties to maintenance
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can set properties to maintenance" 
      });
    }

    const { id } = req.params;
    const { reason } = req.body || {}; // Optional reason for maintenance

    const property = await Property.findById(id)
      .populate("owner", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.status === "Maintenance") {
      return res.status(400).json({ 
        message: "Property is already in maintenance mode" 
      });
    }

    if (property.status !== "Approved" && property.status !== "Suspended") {
      return res.status(400).json({ 
        message: `Cannot set property to maintenance with status: ${property.status}. Only approved or suspended properties can be set to maintenance.` 
      });
    }

    // Update status to Maintenance using findByIdAndUpdate to avoid full validation
    const updateData = { status: "Maintenance" };
    if (reason) {
      // inspectionNotes is multilingual, store reason in both languages
      updateData.inspectionNotes = {
        en: reason,
        ar: reason
      };
    }
    const updatedProperty = await Property.findByIdAndUpdate(id, updateData, { new: true, runValidators: false });
    
    // Update the property object for email notification
    property.status = updatedProperty.status;

    // Send maintenance notification email to property owner
    try {
      const propTitle = getDisplayTitle(property);
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Your property <strong>${escapeHtml(propTitle)}</strong> has been set to <strong>maintenance mode</strong>.</p>
      ${reason ? `<p style="margin: 0 0 12px;"><strong>Reason:</strong> ${escapeHtml(reason)}</p>` : ""}
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">Your property is temporarily unavailable for bookings. We will notify you once it is available again.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Under Maintenance", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: "Property Under Maintenance - Hosta Global",
        html,
      });
      console.log(`✅ Maintenance email sent to ${property.owner.email}`);
    } catch (emailError) {
      console.error("Error sending maintenance email:", emailError);
    }

    res.status(200).json({
      message: "Property set to maintenance mode successfully",
      property: {
        id: property._id,
        title: property.title,
        status: property.status
      }
    });
  } catch (error) {
    console.error("Error setting property to maintenance:", error);
    res.status(500).json({ 
      message: "Failed to set property to maintenance",
      error: error.message 
    });
  }
};

/**
 * Helper function to extract public ID from Cloudinary URL
 * Handles various Cloudinary URL formats:
 * - https://res.cloudinary.com/{cloud}/image/upload/v{version}/{public_id}.{format}
 * - https://res.cloudinary.com/{cloud}/image/upload/{transformations}/{public_id}.{format}
 * - https://res.cloudinary.com/{cloud}/image/upload/{folder}/{public_id}.{format}
 */
const extractPublicIdFromCloudinaryUrl = (url) => {
  if (!url || typeof url !== 'string') return null;
  
  try {
    // Parse the URL
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/').filter(part => part);
    
    // Find the 'upload' index
    const uploadIndex = pathParts.indexOf('upload');
    if (uploadIndex === -1) {
      console.warn("Cloudinary URL does not contain 'upload' path:", url);
      return null;
    }
    
    // Get everything after 'upload'
    const afterUpload = pathParts.slice(uploadIndex + 1);
    if (afterUpload.length === 0) {
      return null;
    }
    
    // Check if first part is a version number (v1234567890)
    let startIndex = 0;
    if (afterUpload[0] && /^v\d+$/.test(afterUpload[0])) {
      startIndex = 1; // Skip version
    }
    
    // Check if first part is a transformation (e.g., c_fill,w_500)
    // Transformations typically contain underscores and don't look like folder paths
    if (startIndex === 0 && afterUpload[0] && afterUpload[0].includes('_') && !afterUpload[0].includes('/')) {
      startIndex = 1; // Skip transformation
    }
    
    // Get the public ID (everything after version/transformation, including folder path)
    let publicId = afterUpload.slice(startIndex).join('/');
    
    // Remove file extension if present (e.g., .jpg, .png, .pdf, .mp4)
    publicId = publicId.replace(/\.[^.]+$/, '');
    
    return publicId || null;
  } catch (error) {
    console.error("Error extracting public ID from URL:", url, error);
    return null;
  }
};

/**
 * Helper function to delete a file from Cloudinary
 */
const deleteFromCloudinary = async (publicId, resourceType = 'image') => {
  if (!publicId) return;
  
  try {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: resourceType
    });
    console.log(`✅ Deleted ${resourceType} from Cloudinary: ${publicId}`);
  } catch (error) {
    console.error(`❌ Error deleting ${resourceType} from Cloudinary (${publicId}):`, error);
    // Don't throw error - continue deleting other files
  }
};

/**
 * DELETE PROPERTY (Super Admin)
 * Super Admin can delete any property
 */
export const deletePropertyForSuperAdmin = async (req, res) => {
  try {
    // Admin and Super Admin can delete properties
    const isAllowed = ["Admin", "Super_Admin", "Super Admin"].includes(req.user.role);
    if (!isAllowed) {
      return res.status(403).json({
        message: "Forbidden: Only Admin and Super Admin can delete properties"
      });
    }

    const { id } = req.params;

    const property = await Property.findById(id)
      .populate("owner", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Delete all media files from Cloudinary before deleting the property
    console.log("🗑️ Starting deletion of property media files from Cloudinary...");
    
    // Delete images
    if (property.images && Array.isArray(property.images) && property.images.length > 0) {
      console.log(`Deleting ${property.images.length} image(s)...`);
      for (const imageUrl of property.images) {
        const publicId = extractPublicIdFromCloudinaryUrl(imageUrl);
        if (publicId) {
          await deleteFromCloudinary(publicId, 'image');
        }
      }
    }

    // Delete videos
    if (property.videos && Array.isArray(property.videos) && property.videos.length > 0) {
      console.log(`Deleting ${property.videos.length} video(s)...`);
      for (const videoUrl of property.videos) {
        const publicId = extractPublicIdFromCloudinaryUrl(videoUrl);
        if (publicId) {
          await deleteFromCloudinary(publicId, 'video');
        }
      }
    }

    // Delete legal papers (PDFs - raw resource type)
    if (property.legalPapers && Array.isArray(property.legalPapers) && property.legalPapers.length > 0) {
      console.log(`Deleting ${property.legalPapers.length} legal paper(s)...`);
      for (const paperUrl of property.legalPapers) {
        const publicId = extractPublicIdFromCloudinaryUrl(paperUrl);
        if (publicId) {
          await deleteFromCloudinary(publicId, 'raw');
        }
      }
    }

    // Delete building images
    if (property.buildingImages && Array.isArray(property.buildingImages) && property.buildingImages.length > 0) {
      console.log(`Deleting ${property.buildingImages.length} building image(s)...`);
      for (const buildingImageUrl of property.buildingImages) {
        const publicId = extractPublicIdFromCloudinaryUrl(buildingImageUrl);
        if (publicId) {
          await deleteFromCloudinary(publicId, 'image');
        }
      }
    }

    // Delete inspection photos
    if (property.inspectionFindings?.inspectionPhotos && Array.isArray(property.inspectionFindings.inspectionPhotos) && property.inspectionFindings.inspectionPhotos.length > 0) {
      console.log(`Deleting ${property.inspectionFindings.inspectionPhotos.length} inspection photo(s)...`);
      for (const inspectionPhotoUrl of property.inspectionFindings.inspectionPhotos) {
        const publicId = extractPublicIdFromCloudinaryUrl(inspectionPhotoUrl);
        if (publicId) {
          await deleteFromCloudinary(publicId, 'image');
        }
      }
    }

    // Delete official documents
    if (property.officialDocuments && Array.isArray(property.officialDocuments) && property.officialDocuments.length > 0) {
      console.log(`Deleting ${property.officialDocuments.length} official document(s)...`);
      for (const docUrl of property.officialDocuments) {
        const publicId = extractPublicIdFromCloudinaryUrl(docUrl);
        if (publicId) {
          await deleteFromCloudinary(publicId, 'raw');
        }
      }
    }

    console.log("✅ Finished deleting property media files from Cloudinary");

    // Delete the property from database
    await Property.findByIdAndDelete(id);

    // Send deletion notification email to property owner
    try {
      const propTitle = getDisplayTitle(property);
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Your property <strong>${escapeHtml(propTitle)}</strong> has been <strong>deleted</strong> from the system.</p>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">If you believe this is an error, please contact our support team immediately.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Deleted", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: "Property Deleted - Hosta Global",
        html,
      });
      console.log(`✅ Deletion email sent to ${property.owner.email}`);
    } catch (emailError) {
      console.error("Error sending deletion email:", emailError);
    }

    res.status(200).json({
      message: "Property deleted successfully"
    });
  } catch (error) {
    console.error("Error deleting property:", error);
    res.status(500).json({ 
      message: "Failed to delete property",
      error: error.message 
    });
  }
};

/**
 * Generate random password
 */
const generateRandomPassword = (length = 12) => {
  const uppercase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const lowercase = "abcdefghijklmnopqrstuvwxyz";
  const numbers = "0123456789";
  const special = "!@#$%^&*";
  const allChars = uppercase + lowercase + numbers + special;
  
  let password = "";
  // Ensure at least one of each type
  password += uppercase[Math.floor(Math.random() * uppercase.length)];
  password += lowercase[Math.floor(Math.random() * lowercase.length)];
  password += numbers[Math.floor(Math.random() * numbers.length)];
  password += special[Math.floor(Math.random() * special.length)];
  
  // Fill the rest randomly
  for (let i = password.length; i < length; i++) {
    password += allChars[Math.floor(Math.random() * allChars.length)];
  }
  
  // Shuffle the password
  return password.split('').sort(() => Math.random() - 0.5).join('');
};

/**
 * CREATE USER ACCOUNT (For any role)
 * Super Admin can create accounts for Admin, Operations, Financial Team, etc.
 * Note: Property Owner accounts are created through separate registration
 * Note: Client accounts require email verification, other roles get credentials via email
 */
export const createUserAccount = async (req, res) => {
  try {
    // Only Super Admin can create user accounts
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can create user accounts" 
      });
    }

    const { 
      fullName, 
      email, 
      password, 
      roleName, 
      isActive = true,
      idNumber,
      phone,
      companyNumber,
      relevantPhoneNumbers,
      address,
      maritalStatus,
      familyMembersNumber,
      personalEmail,
      nationality,
      gender,
      photo,
      idPhoto
    } = req.body;

    // Validate required fields
    if (!fullName || !email || !roleName || !idNumber || !companyNumber || !gender) {
      return res.status(400).json({ 
        message: "Missing required fields: fullName, email, roleName, idNumber, companyNumber, gender" 
      });
    }

    // Validate that photo is provided
    if (!req.files || !req.files.photo || !req.files.photo[0]) {
      return res.status(400).json({ 
        message: "Photo is required. Please upload a photo." 
      });
    }

    // Validate that ID photo is provided
    if (!req.files || !req.files.idPhoto || !req.files.idPhoto[0]) {
      return res.status(400).json({ 
        message: "ID Photo is required. Please upload an ID photo PDF." 
      });
    }

    // Roles that require email verification (Client only)
    const rolesRequiringVerification = ["Client"];
    
    // Determine if this role requires email verification
    const requiresVerification = rolesRequiringVerification.includes(roleName);
    
    // Generate random password if not provided (for non-Client roles)
    let finalPassword = password;
    let passwordWasGenerated = false;
    
    if (!password) {
      if (requiresVerification) {
        return res.status(400).json({ 
          message: "Password is required for Client accounts" 
        });
      }
      // Generate random password for staff/admin roles
      finalPassword = generateRandomPassword(12);
      passwordWasGenerated = true;
    } else {
      // Validate password strength if provided
      if (password.length < 6) {
        return res.status(400).json({ 
          message: "Password must be at least 6 characters long" 
        });
      }
    }

    // Check if email already exists in User model
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: "Email already exists in system" });
    }

    // Check if email exists in PropertyOwner model
    const existingOwner = await PropertyOwner.findOne({ email: email.toLowerCase() });
    if (existingOwner) {
      return res.status(400).json({ message: "Email already exists as Property Owner" });
    }

    // Check if email exists in Client model
    const Client = (await import("../../models/Client.js")).default;
    const existingClient = await Client.findOne({ email: email.toLowerCase() });
    if (existingClient) {
      return res.status(400).json({ message: "Email already exists as Client" });
    }

    // Validate role name
    const validRoles = [
      "Super_Admin",
      "Admin", 
      "Operations",
      "Financial Team",
      "Booking Agent",
      "Check-In/Check-Out Agent",
      "Housekeeping",
      "Marketing Team",
      "Call_Center_Agent"
    ];

    // Note: Property Owner and Client should use separate registration endpoints
    if (roleName === "Property Owner" || roleName === "Property_Owner") {
      return res.status(400).json({ 
        message: "Property Owner accounts must be created through the property owner registration endpoint" 
      });
    }

    if (roleName === "Client") {
      return res.status(400).json({ 
        message: "Client accounts must be created through the client registration endpoint" 
      });
    }

    if (!validRoles.includes(roleName)) {
      return res.status(400).json({ 
        message: `Invalid role. Must be one of: ${validRoles.join(", ")}` 
      });
    }

    // Find the role
    const role = await Role.findOne({ name: roleName });
    if (!role) {
      return res.status(404).json({ message: `Role '${roleName}' not found in database` });
    }

    // Check if ID number already exists
    const existingIdNumber = await User.findOne({ idNumber: idNumber.trim() });
    if (existingIdNumber) {
      return res.status(400).json({ message: "ID Number already exists" });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(finalPassword, 12);

    // Set emailVerified based on role
    // Client requires verification, other roles are auto-verified
    const emailVerified = requiresVerification ? false : true;

    // Handle photo upload if provided (from FormData)
    let photoData = null;
    if (req.files && req.files.photo && req.files.photo[0]) {
      try {
        const cloudinary = (await import("../../config/cloudinary.js")).default;
        const uploadToCloudinary = (fileBuffer, folderName) => {
          return new Promise((resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream(
              { resource_type: "auto", folder: folderName },
              (error, result) => {
                if (error) reject(error);
                else resolve(result);
              }
            );
            stream.end(fileBuffer);
          });
        };
        const uploadResult = await uploadToCloudinary(req.files.photo[0].buffer, "users/photos");
        photoData = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id
        };
      } catch (uploadError) {
        console.error("Photo upload error:", uploadError);
        return res.status(500).json({ message: "Failed to upload photo" });
      }
    } else if (photo) {
      // If photo URL is provided directly (for testing or manual entry)
      photoData = { url: photo, publicId: null };
    }

    // Handle ID photo upload if provided (PDF)
    let idPhotoData = null;
    if (req.files && req.files.idPhoto && req.files.idPhoto[0]) {
      try {
        const cloudinary = (await import("../../config/cloudinary.js")).default;
        const uploadToCloudinary = (fileBuffer, folderName) => {
          return new Promise((resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream(
              { resource_type: "auto", folder: folderName },
              (error, result) => {
                if (error) reject(error);
                else resolve(result);
              }
            );
            stream.end(fileBuffer);
          });
        };
        const uploadResult = await uploadToCloudinary(req.files.idPhoto[0].buffer, "users/id-photos");
        idPhotoData = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id
        };
      } catch (uploadError) {
        console.error("ID photo upload error:", uploadError);
        return res.status(500).json({ message: "Failed to upload ID photo" });
      }
    } else if (idPhoto) {
      // If ID photo URL is provided directly
      idPhotoData = { url: idPhoto, publicId: null };
    }

    // Process relevant phone numbers (ensure it's an array with max 2 items)
    let processedRelevantPhones = [];
    if (relevantPhoneNumbers) {
      if (Array.isArray(relevantPhoneNumbers)) {
        // Already an array, clean and filter
        processedRelevantPhones = relevantPhoneNumbers
          .slice(0, 2)
          .map(p => String(p || "").trim())
          .filter(p => p !== "");
      } else if (typeof relevantPhoneNumbers === 'string') {
        try {
          // Try to parse as JSON first (handles JSON.stringify'd arrays)
          const parsed = JSON.parse(relevantPhoneNumbers);
          if (Array.isArray(parsed)) {
            processedRelevantPhones = parsed
              .slice(0, 2)
              .map(p => String(p || "").trim())
              .filter(p => p !== "");
          } else {
            // Single value
            const cleaned = String(parsed).trim();
            if (cleaned) processedRelevantPhones = [cleaned];
          }
        } catch (e) {
          // Not JSON, try splitting by comma
          processedRelevantPhones = relevantPhoneNumbers
            .split(',')
            .slice(0, 2)
            .map(p => p.trim())
            .filter(p => p !== "");
        }
      }
    }

    // Create user with all fields
    const userData = {
      fullName: fullName.trim(),
      email: email.toLowerCase().trim(),
      password: hashedPassword,
      role: role._id,
      isActive,
      emailVerified,
      idNumber: idNumber.trim(),
      companyNumber: companyNumber.trim(),
      gender: gender,
      ...(phone && { phone: phone.trim() }),
      ...(processedRelevantPhones.length > 0 && { relevantPhoneNumbers: processedRelevantPhones }),
      ...(address && { address: address.trim() }),
      ...(maritalStatus && { maritalStatus }),
      ...(familyMembersNumber !== undefined && { familyMembersNumber: parseInt(familyMembersNumber) || 0 }),
      ...(personalEmail && { personalEmail: personalEmail.toLowerCase().trim() }),
      ...(nationality && { nationality: nationality.trim() }),
      ...(photoData && { photo: photoData }),
      ...(idPhotoData && { idPhoto: idPhotoData })
    };

    const user = await User.create(userData);

    // Populate role for response
    await user.populate("role", "name permissions");

    // Send appropriate email based on role
    try {
      if (requiresVerification) {
        // For Client: Send verification email (similar to registration)
        const crypto = await import("crypto");
        const verificationToken = crypto.randomBytes(32).toString("hex");
        user.emailVerificationToken = verificationToken;
        user.emailVerificationTokenExpires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24h
        await user.save();

        const { sendVerificationEmail } = await import("../../utils/email.js");
        await sendVerificationEmail(user.email, verificationToken);
        console.log(`✅ Verification email sent to ${user.email}`);
      } else {
        // For other roles: Send credentials email
        await sendNotificationEmail({
          to: user.email,
          subject: "Your Host Global Account Credentials",
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              <h2 style="color: #333;">Welcome to Host Global!</h2>
              <p>Dear ${user.fullName},</p>
              <p>Your account has been created successfully.</p>
              <p><strong>Role:</strong> ${roleName}</p>
              <p><strong>Email/Username:</strong> ${user.email}</p>
              <p><strong>Password:</strong> <code style="background-color: #f5f5f5; padding: 5px 10px; border-radius: 3px; font-size: 14px;">${finalPassword}</code></p>
              <p style="background-color: #fff3cd; padding: 15px; border-radius: 5px; border-left: 4px solid #ffc107;">
                <strong>⚠️ Important:</strong> Please change your password after your first login for security purposes.
              </p>
              <p>You can now log in to the system using the credentials above.</p>
              <p>If you have any questions, please contact the system administrator.</p>
              <p>Best regards,<br>Host Global Team</p>
            </div>
          `
        });
        console.log(`✅ Credentials email sent to ${user.email}`);
      }
    } catch (emailError) {
      console.error("Error sending email:", emailError);
      // Don't fail the request if email fails, but log it
    }

    // Prepare response
    const response = {
      message: `User account created successfully for role: ${roleName}`,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role.name,
        isActive: user.isActive,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt
      }
    };

    // Include password in response only if it was generated (for non-Client roles)
    // This allows Super Admin to see the password if needed
    if (passwordWasGenerated && !requiresVerification) {
      response.generatedPassword = finalPassword;
      response.message += ". Password has been sent to user's email.";
    }

    res.status(201).json(response);
  } catch (error) {
    console.error("Error creating user account:", error);
    
    // Handle duplicate email error
    if (error.code === 11000) {
      return res.status(400).json({ message: "Email already exists" });
    }
    
    res.status(500).json({ 
      message: "Failed to create user account",
      error: error.message 
    });
  }
};

/**
 * GET ALL USERS (with filters)
 * Super Admin can view all users with optional role filter
 */
export const getAllUsers = async (req, res) => {
  try {
    const { roleName, isActive, emailVerified, page = 1, limit = 20 } = req.query;

    const filter = {};

    if (roleName) {
      const role = await Role.findOne({ name: roleName });
      if (role) {
        filter.role = role._id;
      } else {
        return res.status(404).json({ message: `Role '${roleName}' not found` });
      }
    }

    if (isActive !== undefined) {
      filter.isActive = isActive === "true" || isActive === true;
    }

    if (emailVerified !== undefined) {
      filter.emailVerified = emailVerified === "true" || emailVerified === true;
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Execute query
    const [users, total] = await Promise.all([
      User.find(filter)
        .populate("role", "name permissions")
        .select("-password -emailVerificationToken")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      User.countDocuments(filter)
    ]);

    res.status(200).json({
      message: "Users retrieved successfully",
      count: users.length,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      users
    });
  } catch (error) {
    console.error("Error fetching users:", error);
    res.status(500).json({ 
      message: "Failed to fetch users",
      error: error.message 
    });
  }
};

/**
 * GET ALL CLIENTS
 * Super Admin and Admin can view all clients
 */
export const getAllClients = async (req, res) => {
  try {
    const { email, isActive, emailVerified, page = 1, limit = 20 } = req.query;

    const filter = {};

    if (email) {
      filter.email = email.toLowerCase();
    }

    if (isActive !== undefined) {
      filter.isActive = isActive === "true" || isActive === true;
    }

    if (emailVerified !== undefined) {
      filter.emailVerified = emailVerified === "true" || emailVerified === true;
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const Client = (await import("../../models/Client.js")).default;

    // Execute query
    const [clients, total] = await Promise.all([
      Client.find(filter)
        .select("-password -emailVerificationToken -passwordResetToken")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Client.countDocuments(filter)
    ]);

    res.status(200).json({
      message: "Clients retrieved successfully",
      count: clients.length,
      total,
      page: parseInt(page),
      totalPages: Math.ceil(total / parseInt(limit)),
      clients
    });
  } catch (error) {
    console.error("Error fetching clients:", error);
    res.status(500).json({ 
      message: "Failed to fetch clients",
      error: error.message 
    });
  }
};

/**
 * VERIFY CLIENT EMAIL (Admin only)
 * Super Admin and Admin can verify a client's email
 */
export const verifyClientEmail = async (req, res) => {
  try {
    const { id } = req.params;

    const Client = (await import("../../models/Client.js")).default;
    const client = await Client.findById(id);

    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    client.emailVerified = true;
    client.emailVerificationToken = undefined;
    client.emailVerificationTokenExpires = undefined;
    await client.save();

    res.status(200).json({
      message: "Client email verified successfully",
      client: {
        id: client._id,
        email: client.email,
        emailVerified: client.emailVerified
      }
    });
  } catch (error) {
    console.error("Error verifying client email:", error);
    res.status(500).json({ 
      message: "Failed to verify client email",
      error: error.message 
    });
  }
};

/**
 * GET USER BY ID
 * Super Admin can view details of a specific user
 */
export const getUserById = async (req, res) => {
  try {
    const { id } = req.params;

    const user = await User.findById(id)
      .populate("role", "name permissions")
      .select("-password -emailVerificationToken")
      .lean();

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    res.status(200).json({
      message: "User retrieved successfully",
      user
    });
  } catch (error) {
    console.error("Error fetching user:", error);
    res.status(500).json({ 
      message: "Failed to fetch user",
      error: error.message 
    });
  }
};

/**
 * UPDATE USER ACCOUNT
 * Super Admin can update user details
 */
export const updateUserAccount = async (req, res) => {
  try {
    // Only Super Admin can update user accounts
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can update user accounts" 
      });
    }

    const { id } = req.params;
    
    // Parse JSON fields from req.body (if sent as JSON string or FormData)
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
      email,
      password,
      roleName,
      isActive,
      emailVerified,
      phone,
      relevantPhoneNumbers,
      address,
      maritalStatus,
      familyMembersNumber,
      personalEmail,
      nationality,
      gender
    } = bodyData;

    const user = await User.findById(id).populate("role");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Prevent updating Super Admin account (security)
    if (user.role.name === "Super_Admin" && id !== req.user.id) {
      return res.status(403).json({ 
        message: "Cannot update another Super Admin account" 
      });
    }

    // Update basic fields
    if (fullName !== undefined) user.fullName = fullName.trim();
    if (email) {
      // Check if new email already exists
      const existingUser = await User.findOne({ 
        email: email.toLowerCase().trim(),
        _id: { $ne: id }
      });
      if (existingUser) {
        return res.status(400).json({ message: "Email already exists" });
      }
      user.email = email.toLowerCase().trim();
    }
    if (password) {
      if (password.length < 6) {
        return res.status(400).json({ message: "Password must be at least 6 characters" });
      }
      user.password = await bcrypt.hash(password, 12);
    }
    if (roleName) {
      const role = await Role.findOne({ name: roleName });
      if (!role) {
        return res.status(404).json({ message: `Role '${roleName}' not found` });
      }
      user.role = role._id;
    }
    if (isActive !== undefined) user.isActive = isActive;
    if (emailVerified !== undefined) user.emailVerified = emailVerified;

    // Update profile fields (changeable)
    if (phone !== undefined) user.phone = phone;
    if (relevantPhoneNumbers !== undefined) {
      let processedPhones = [];
      if (Array.isArray(relevantPhoneNumbers)) {
        // Already an array, clean and filter
        processedPhones = relevantPhoneNumbers
          .slice(0, 2)
          .map(p => String(p || "").trim())
          .filter(p => p !== "");
      } else if (typeof relevantPhoneNumbers === 'string') {
        try {
          // Try to parse as JSON first (handles JSON.stringify'd arrays)
          const parsed = JSON.parse(relevantPhoneNumbers);
          if (Array.isArray(parsed)) {
            processedPhones = parsed
              .slice(0, 2)
              .map(p => String(p || "").trim())
              .filter(p => p !== "");
          } else {
            // Single value
            const cleaned = String(parsed).trim();
            if (cleaned) processedPhones = [cleaned];
          }
        } catch (e) {
          // Not JSON, try splitting by comma
          processedPhones = relevantPhoneNumbers
            .split(',')
            .slice(0, 2)
            .map(p => p.trim())
            .filter(p => p !== "");
        }
      }
      user.relevantPhoneNumbers = processedPhones;
    }
    if (address !== undefined) user.address = address;
    if (maritalStatus !== undefined) user.maritalStatus = maritalStatus;
    if (familyMembersNumber !== undefined) user.familyMembersNumber = parseInt(familyMembersNumber) || 0;
    if (personalEmail !== undefined) user.personalEmail = personalEmail;
    if (nationality !== undefined) user.nationality = nationality;
    if (gender !== undefined) user.gender = gender;

    // Handle photo upload
    if (req.files && req.files.photo && req.files.photo.length > 0) {
      try {
        const cloudinary = (await import("../../config/cloudinary.js")).default;
        // Delete old photo if exists
        if (user.photo?.publicId) {
          try {
            await cloudinary.uploader.destroy(user.photo.publicId);
          } catch (error) {
            console.error("Error deleting old photo:", error);
          }
        }
        // Upload new photo using buffer (for multer memory storage)
        const uploadToCloudinary = (fileBuffer, folderName) => {
          return new Promise((resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream(
              { resource_type: "auto", folder: folderName },
              (error, result) => {
                if (error) reject(error);
                else resolve(result);
              }
            );
            stream.end(fileBuffer);
          });
        };

        const uploadResult = await uploadToCloudinary(req.files.photo[0].buffer, "users/photos");
        user.photo = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id,
        };
      } catch (uploadError) {
        console.error("Photo upload error:", uploadError);
        return res.status(500).json({ message: "Failed to upload photo" });
      }
    }

    // Handle ID photo upload
    if (req.files && req.files.idPhoto && req.files.idPhoto.length > 0) {
      try {
        const cloudinary = (await import("../../config/cloudinary.js")).default;
        // Delete old ID photo if exists
        if (user.idPhoto?.publicId) {
          try {
            await cloudinary.uploader.destroy(user.idPhoto.publicId);
          } catch (error) {
            console.error("Error deleting old ID photo:", error);
          }
        }
        // Upload new ID photo using buffer (for multer memory storage)
        const uploadToCloudinary = (fileBuffer, folderName) => {
          return new Promise((resolve, reject) => {
            const stream = cloudinary.uploader.upload_stream(
              { resource_type: "auto", folder: folderName },
              (error, result) => {
                if (error) reject(error);
                else resolve(result);
              }
            );
            stream.end(fileBuffer);
          });
        };

        const uploadResult = await uploadToCloudinary(req.files.idPhoto[0].buffer, "users/id-photos");
        user.idPhoto = {
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id,
        };
      } catch (uploadError) {
        console.error("ID photo upload error:", uploadError);
        return res.status(500).json({ message: "Failed to upload ID photo" });
      }
    }

    await user.save();
    await user.populate("role", "name permissions");

    res.status(200).json({
      message: "User account updated successfully",
      user
    });
  } catch (error) {
    console.error("Error updating user:", error);
    res.status(500).json({ 
      message: "Failed to update user account",
      error: error.message 
    });
  }
};

/**
 * DELETE/DEACTIVATE USER ACCOUNT
 * Super Admin can deactivate user accounts
 */
export const deactivateUserAccount = async (req, res) => {
  try {
    // Only Super Admin can deactivate user accounts
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can deactivate user accounts" 
      });
    }

    const { id } = req.params;

    const user = await User.findById(id).populate("role");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Prevent deactivating own account
    if (id === req.user.id) {
      return res.status(400).json({ message: "Cannot deactivate your own account" });
    }

    // Prevent deactivating Super Admin accounts
    if (user.role.name === "Super_Admin") {
      return res.status(403).json({ message: "Cannot deactivate Super Admin account" });
    }

    user.isActive = false;
    await user.save();

    res.status(200).json({
      message: "User account deactivated successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        isActive: user.isActive
      }
    });
  } catch (error) {
    console.error("Error deactivating user:", error);
    res.status(500).json({ 
      message: "Failed to deactivate user account",
      error: error.message 
    });
  }
};

/**
 * ACTIVATE USER ACCOUNT
 * Super Admin can activate user accounts
 */
export const activateUserAccount = async (req, res) => {
  try {
    // Only Super Admin can activate user accounts
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can activate user accounts" 
      });
    }

    const { id } = req.params;

    const user = await User.findById(id).populate("role");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Prevent activating Super Admin accounts (they should always be active)
    if (user.role.name === "Super_Admin") {
      return res.status(403).json({ message: "Super Admin accounts are always active" });
    }

    user.isActive = true;
    await user.save();

    res.status(200).json({
      message: "User account activated successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        isActive: user.isActive
      }
    });
  } catch (error) {
    console.error("Error activating user:", error);
    res.status(500).json({ 
      message: "Failed to activate user account",
      error: error.message 
    });
  }
};

/**
 * DELETE PROPERTY OWNER ACCOUNT
 * Super Admin can permanently delete property owner accounts
 */
export const deletePropertyOwnerAccount = async (req, res) => {
  try {
    // Only Super Admin can delete property owner accounts
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can delete property owner accounts" 
      });
    }

    const { id } = req.params;

    const owner = await PropertyOwner.findById(id).populate("role", "name");
    if (!owner) {
      return res.status(404).json({ message: "Property owner not found" });
    }

    // Delete all media files from Cloudinary before deleting the owner
    console.log("🗑️ Starting deletion of property owner media files from Cloudinary...");
    
    // Delete personal photo
    if (owner.personalPhoto?.publicId) {
      try {
        await cloudinary.uploader.destroy(owner.personalPhoto.publicId);
        console.log("✅ Deleted personal photo");
      } catch (cloudinaryError) {
        console.error("Error deleting personal photo from Cloudinary:", cloudinaryError);
      }
    }

    // Delete ID card
    if (owner.idCard?.publicId) {
      try {
        await cloudinary.uploader.destroy(owner.idCard.publicId);
        console.log("✅ Deleted ID card");
      } catch (cloudinaryError) {
        console.error("Error deleting ID card from Cloudinary:", cloudinaryError);
      }
    }

    // Delete official documents
    if (owner.officialDocuments && Array.isArray(owner.officialDocuments) && owner.officialDocuments.length > 0) {
      console.log(`Deleting ${owner.officialDocuments.length} official document(s)...`);
      for (const doc of owner.officialDocuments) {
        if (doc.url) {
          const publicId = extractPublicIdFromCloudinaryUrl(doc.url);
          if (publicId) {
            try {
              await deleteFromCloudinary(publicId, 'raw');
            } catch (cloudinaryError) {
              console.error("Error deleting official document from Cloudinary:", cloudinaryError);
            }
          }
        }
      }
    }

    // Delete document bucket files
    if (owner.documentBucket && Array.isArray(owner.documentBucket) && owner.documentBucket.length > 0) {
      console.log(`Deleting ${owner.documentBucket.length} document bucket file(s)...`);
      for (const doc of owner.documentBucket) {
        if (doc.url) {
          const publicId = extractPublicIdFromCloudinaryUrl(doc.url);
          if (publicId) {
            try {
              await deleteFromCloudinary(publicId, 'raw');
            } catch (cloudinaryError) {
              console.error("Error deleting document bucket file from Cloudinary:", cloudinaryError);
            }
          }
        }
      }
    }

    // Delete all properties associated with this owner
    const ownerProperties = await Property.find({ owner: id });
    if (ownerProperties.length > 0) {
      console.log(`Deleting ${ownerProperties.length} property/properties associated with this owner...`);
      for (const property of ownerProperties) {
        // Delete property media files (reuse the logic from deletePropertyForSuperAdmin)
        // Delete images
        if (property.images && Array.isArray(property.images) && property.images.length > 0) {
          for (const imageUrl of property.images) {
            const publicId = extractPublicIdFromCloudinaryUrl(imageUrl);
            if (publicId) {
              try {
                await deleteFromCloudinary(publicId, 'image');
              } catch (error) {
                console.error("Error deleting property image:", error);
              }
            }
          }
        }

        // Delete videos
        if (property.videos && Array.isArray(property.videos) && property.videos.length > 0) {
          for (const videoUrl of property.videos) {
            const publicId = extractPublicIdFromCloudinaryUrl(videoUrl);
            if (publicId) {
              try {
                await deleteFromCloudinary(publicId, 'video');
              } catch (error) {
                console.error("Error deleting property video:", error);
              }
            }
          }
        }

        // Delete legal papers
        if (property.legalPapers && Array.isArray(property.legalPapers) && property.legalPapers.length > 0) {
          for (const paperUrl of property.legalPapers) {
            const publicId = extractPublicIdFromCloudinaryUrl(paperUrl);
            if (publicId) {
              try {
                await deleteFromCloudinary(publicId, 'raw');
              } catch (error) {
                console.error("Error deleting legal paper:", error);
              }
            }
          }
        }

        // Delete building images
        if (property.buildingImages && Array.isArray(property.buildingImages) && property.buildingImages.length > 0) {
          for (const buildingImageUrl of property.buildingImages) {
            const publicId = extractPublicIdFromCloudinaryUrl(buildingImageUrl);
            if (publicId) {
              try {
                await deleteFromCloudinary(publicId, 'image');
              } catch (error) {
                console.error("Error deleting building image:", error);
              }
            }
          }
        }

        // Delete official documents
        if (property.officialDocuments && Array.isArray(property.officialDocuments) && property.officialDocuments.length > 0) {
          for (const docUrl of property.officialDocuments) {
            const publicId = extractPublicIdFromCloudinaryUrl(docUrl);
            if (publicId) {
              try {
                await deleteFromCloudinary(publicId, 'raw');
              } catch (error) {
                console.error("Error deleting property official document:", error);
              }
            }
          }
        }

        // Delete inspection photos
        if (property.inspectionFindings?.inspectionPhotos && Array.isArray(property.inspectionFindings.inspectionPhotos) && property.inspectionFindings.inspectionPhotos.length > 0) {
          for (const inspectionPhotoUrl of property.inspectionFindings.inspectionPhotos) {
            const publicId = extractPublicIdFromCloudinaryUrl(inspectionPhotoUrl);
            if (publicId) {
              try {
                await deleteFromCloudinary(publicId, 'image');
              } catch (error) {
                console.error("Error deleting inspection photo:", error);
              }
            }
          }
        }

        // Delete the property
        await Property.findByIdAndDelete(property._id);
      }
      console.log(`✅ Deleted ${ownerProperties.length} property/properties`);
    }

    // Delete the property owner
    await PropertyOwner.findByIdAndDelete(id);

    res.status(200).json({
      message: "Property owner account and all associated data deleted successfully",
      owner: {
        id: owner._id,
        fullName: owner.fullName,
        email: owner.email
      }
    });
  } catch (error) {
    console.error("Error deleting property owner:", error);
    res.status(500).json({ 
      message: "Failed to delete property owner account",
      error: error.message 
    });
  }
};

/**
 * DELETE USER ACCOUNT
 * Super Admin can permanently delete user accounts
 */
export const deleteUserAccount = async (req, res) => {
  try {
    // Only Super Admin can delete user accounts
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can delete user accounts" 
      });
    }

    const { id } = req.params;

    const user = await User.findById(id).populate("role");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Prevent deleting own account
    if (id === req.user.id) {
      return res.status(400).json({ message: "Cannot delete your own account" });
    }

    // Prevent deleting Super Admin accounts
    if (user.role.name === "Super_Admin") {
      return res.status(403).json({ message: "Cannot delete Super Admin account" });
    }

    // Delete user photos from Cloudinary if they exist
    const cloudinary = (await import("../../config/cloudinary.js")).default;
    if (user.photo?.publicId) {
      try {
        await cloudinary.uploader.destroy(user.photo.publicId);
      } catch (cloudinaryError) {
        console.error("Error deleting photo from Cloudinary:", cloudinaryError);
      }
    }
    if (user.idPhoto?.publicId) {
      try {
        await cloudinary.uploader.destroy(user.idPhoto.publicId);
      } catch (cloudinaryError) {
        console.error("Error deleting ID photo from Cloudinary:", cloudinaryError);
      }
    }

    // Delete the user
    await User.findByIdAndDelete(id);

    res.status(200).json({
      message: "User account deleted successfully",
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email
      }
    });
  } catch (error) {
    console.error("Error deleting user:", error);
    res.status(500).json({ 
      message: "Failed to delete user account",
      error: error.message 
    });
  }
};

/**
 * PACKAGE MANAGEMENT
 * Super Admin can create, read, update, and delete packages
 */

// Get all packages
export const getAllPackages = async (req, res) => {
  try {
    const { isActive } = req.query;
    const filter = {};
    if (isActive !== undefined) {
      filter.isActive = isActive === "true";
    }

    const packages = await Package.find(filter)
      .populate("properties", "title shortId")
      .sort({ createdAt: -1 });
    
    res.status(200).json({
      message: "Packages retrieved successfully",
      count: packages.length,
      packages
    });
  } catch (error) {
    console.error("Error fetching packages:", error);
    res.status(500).json({ 
      message: "Failed to fetch packages",
      error: error.message 
    });
  }
};

// Get package by ID
export const getPackageById = async (req, res) => {
  try {
    const { id } = req.params;
    const packageDoc = await Package.findById(id).populate("properties", "title shortId");
    
    if (!packageDoc) {
      return res.status(404).json({ message: "Package not found" });
    }
    
    res.status(200).json({
      message: "Package retrieved successfully",
      package: packageDoc
    });
  } catch (error) {
    console.error("Error fetching package:", error);
    res.status(500).json({ 
      message: "Failed to fetch package",
      error: error.message 
    });
  }
};

// Create package
export const createPackage = async (req, res) => {
  try {
    // Only Super Admin can create packages
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can create packages" 
      });
    }

    const { nameEn, nameAr, descriptionEn, descriptionAr, price, selectedDates, packageType, discountPercentage, isActive, properties: propertiesIds } = req.body;

    // Validate required fields
    if (!nameEn || !nameAr) {
      return res.status(400).json({ 
        message: "Package name (both English and Arabic) is required" 
      });
    }

    if (!price || price < 0) {
      return res.status(400).json({ 
        message: "Package price is required and must be greater than or equal to 0" 
      });
    }

    if (!selectedDates || !Array.isArray(selectedDates) || selectedDates.length === 0) {
      return res.status(400).json({ 
        message: "At least one date must be selected for the package" 
      });
    }

    // Convert date strings to Date objects
    const dates = selectedDates.map(dateStr => new Date(dateStr));

    const propertyIds = Array.isArray(propertiesIds) ? propertiesIds.filter(Boolean).map((id) => (typeof id === "object" && id?._id ? id._id : id)) : [];

    // Create package
    const packageDoc = await Package.create({
      name: {
        en: nameEn.trim(),
        ar: nameAr.trim()
      },
      description: {
        en: descriptionEn?.trim() || "",
        ar: descriptionAr?.trim() || ""
      },
      price: parseFloat(price),
      selectedDates: dates,
      packageType: packageType || "Custom",
      discountPercentage: discountPercentage ? parseFloat(discountPercentage) : 0,
      isActive: isActive !== undefined ? isActive : true,
      properties: propertyIds
    });

    // Sync: add this package to each selected property's packages array
    for (const propId of propertyIds) {
      await Property.findByIdAndUpdate(propId, { $addToSet: { packages: packageDoc._id } });
    }

    res.status(201).json({
      message: "Package created successfully",
      package: packageDoc
    });
  } catch (error) {
    console.error("Error creating package:", error);
    res.status(500).json({ 
      message: "Failed to create package",
      error: error.message 
    });
  }
};

// Update package
export const updatePackage = async (req, res) => {
  try {
    // Only Super Admin can update packages
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can update packages" 
      });
    }

    const { id } = req.params;
    const { nameEn, nameAr, descriptionEn, descriptionAr, price, selectedDates, packageType, discountPercentage, isActive, properties: propertiesIds } = req.body;

    const packageDoc = await Package.findById(id);
    if (!packageDoc) {
      return res.status(404).json({ message: "Package not found" });
    }

    // Update fields
    if (nameEn !== undefined) packageDoc.name.en = nameEn.trim();
    if (nameAr !== undefined) packageDoc.name.ar = nameAr.trim();
    if (descriptionEn !== undefined) packageDoc.description.en = descriptionEn.trim();
    if (descriptionAr !== undefined) packageDoc.description.ar = descriptionAr.trim();
    if (price !== undefined) packageDoc.price = parseFloat(price);
    if (selectedDates !== undefined && Array.isArray(selectedDates) && selectedDates.length > 0) {
      packageDoc.selectedDates = selectedDates.map(dateStr => new Date(dateStr));
    }
    if (packageType !== undefined) packageDoc.packageType = packageType;
    if (discountPercentage !== undefined) packageDoc.discountPercentage = parseFloat(discountPercentage);
    if (isActive !== undefined) packageDoc.isActive = isActive;

    if (propertiesIds !== undefined) {
      const newIds = Array.isArray(propertiesIds) ? propertiesIds.filter(Boolean).map((p) => (typeof p === "object" && p?._id ? p._id : p).toString()) : [];
      const oldIds = (packageDoc.properties || []).map((p) => p.toString());
      packageDoc.properties = newIds;

      // Add this package to newly selected properties
      for (const propId of newIds) {
        if (!oldIds.includes(propId)) {
          await Property.findByIdAndUpdate(propId, { $addToSet: { packages: id } });
        }
      }
      // Remove this package from deselected properties
      for (const propId of oldIds) {
        if (!newIds.includes(propId)) {
          await Property.findByIdAndUpdate(propId, { $pull: { packages: id } });
        }
      }
    }

    await packageDoc.save();

    res.status(200).json({
      message: "Package updated successfully",
      package: packageDoc
    });
  } catch (error) {
    console.error("Error updating package:", error);
    res.status(500).json({ 
      message: "Failed to update package",
      error: error.message 
    });
  }
};

// Delete package
export const deletePackage = async (req, res) => {
  try {
    // Only Super Admin can delete packages
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can delete packages" 
      });
    }

    const { id } = req.params;
    const packageDoc = await Package.findById(id);
    
    if (!packageDoc) {
      return res.status(404).json({ message: "Package not found" });
    }

    // Check if package is used by any properties
    const propertiesUsingPackage = await Property.find({ packages: id });
    if (propertiesUsingPackage.length > 0) {
      return res.status(400).json({ 
        message: `Cannot delete package. It is currently used by ${propertiesUsingPackage.length} property/properties. Please remove it from properties first.` 
      });
    }

    await Package.findByIdAndDelete(id);

    res.status(200).json({
      message: "Package deleted successfully"
    });
  } catch (error) {
    console.error("Error deleting package:", error);
    res.status(500).json({ 
      message: "Failed to delete package",
      error: error.message 
    });
  }
};

/**
 * PROMO CODE MANAGEMENT
 * Admin and Super Admin can create, read, update, and delete promo codes
 */

// Get all promo codes
export const getAllPromoCodes = async (req, res) => {
  try {
    const { isActive, code } = req.query;
    const filter = {};
    
    if (isActive !== undefined) {
      filter.isActive = isActive === "true";
    }
    
    if (code) {
      filter.code = { $regex: code.toUpperCase(), $options: "i" };
    }

    const promoCodes = await PromoCode.find(filter)
      .populate("createdBy", "fullName email")
      .populate("applicableProperties", "title shortId")
      .sort({ createdAt: -1 });
    
    res.status(200).json({
      message: "Promo codes retrieved successfully",
      count: promoCodes.length,
      promoCodes
    });
  } catch (error) {
    console.error("Error fetching promo codes:", error);
    res.status(500).json({ 
      message: "Failed to fetch promo codes",
      error: error.message 
    });
  }
};

// Get promo code by ID
export const getPromoCodeById = async (req, res) => {
  try {
    const { id } = req.params;
    const promoCode = await PromoCode.findById(id)
      .populate("createdBy", "fullName email")
      .populate("applicableProperties", "title shortId");
    
    if (!promoCode) {
      return res.status(404).json({ message: "Promo code not found" });
    }
    
    res.status(200).json({
      message: "Promo code retrieved successfully",
      promoCode
    });
  } catch (error) {
    console.error("Error fetching promo code:", error);
    res.status(500).json({ 
      message: "Failed to fetch promo code",
      error: error.message 
    });
  }
};

// Get promo code by code string
export const getPromoCodeByCode = async (req, res) => {
  try {
    const { code } = req.params;
    const promoCode = await PromoCode.findOne({ code: code.toUpperCase() })
      .populate("createdBy", "fullName email")
      .populate("applicableProperties", "title shortId");
    
    if (!promoCode) {
      return res.status(404).json({ message: "Promo code not found" });
    }
    
    res.status(200).json({
      message: "Promo code retrieved successfully",
      promoCode
    });
  } catch (error) {
    console.error("Error fetching promo code:", error);
    res.status(500).json({ 
      message: "Failed to fetch promo code",
      error: error.message 
    });
  }
};

// Create promo code
export const createPromoCode = async (req, res) => {
  try {
    const {
      code,
      nameEn,
      nameAr,
      descriptionEn,
      descriptionAr,
      discountType,
      discountValue,
      maxDiscountAmount,
      minimumAmount,
      maxUses,
      maxUsesPerUser,
      validFrom,
      validUntil,
      applicablePropertyTypes,
      applicableProperties,
      isActive
    } = req.body;

    // Validate required fields
    if (!code || !code.trim()) {
      return res.status(400).json({ 
        message: "Promo code is required" 
      });
    }

    if (!nameEn || !nameAr) {
      return res.status(400).json({ 
        message: "Promo code name (both English and Arabic) is required" 
      });
    }

    if (!discountType || !["percentage", "fixed"].includes(discountType)) {
      return res.status(400).json({ 
        message: "Valid discount type (percentage or fixed) is required" 
      });
    }

    if (discountValue === undefined || discountValue < 0) {
      return res.status(400).json({ 
        message: "Discount value is required and must be greater than or equal to 0" 
      });
    }

    if (discountType === "percentage" && (discountValue > 100 || discountValue < 0)) {
      return res.status(400).json({ 
        message: "Percentage discount must be between 0 and 100" 
      });
    }

    if (!validFrom || !validUntil) {
      return res.status(400).json({ 
        message: "Valid from and valid until dates are required" 
      });
    }

    const validFromDate = new Date(validFrom);
    const validUntilDate = new Date(validUntil);

    if (validUntilDate <= validFromDate) {
      return res.status(400).json({ 
        message: "Valid until date must be after valid from date" 
      });
    }

    // Check if code already exists
    const existingCode = await PromoCode.findOne({ code: code.toUpperCase().trim() });
    if (existingCode) {
      return res.status(400).json({ 
        message: "Promo code already exists" 
      });
    }

    // Create promo code
    const promoCode = await PromoCode.create({
      code: code.toUpperCase().trim(),
      name: {
        en: nameEn.trim(),
        ar: nameAr.trim()
      },
      description: {
        en: descriptionEn?.trim() || "",
        ar: descriptionAr?.trim() || ""
      },
      discountType,
      discountValue: parseFloat(discountValue),
      maxDiscountAmount: maxDiscountAmount ? parseFloat(maxDiscountAmount) : undefined,
      minimumAmount: minimumAmount ? parseFloat(minimumAmount) : 0,
      maxUses: maxUses ? parseInt(maxUses) : undefined,
      maxUsesPerUser: maxUsesPerUser ? parseInt(maxUsesPerUser) : 1,
      validFrom: validFromDate,
      validUntil: validUntilDate,
      applicablePropertyTypes: applicablePropertyTypes && Array.isArray(applicablePropertyTypes) 
        ? applicablePropertyTypes 
        : [],
      applicableProperties: applicableProperties && Array.isArray(applicableProperties)
        ? applicableProperties.map(id => mongoose.Types.ObjectId.isValid(id) ? id : null).filter(Boolean)
        : [],
      isActive: isActive !== undefined ? isActive : true,
      createdBy: req.user.id || req.user._id
    });

    const populatedPromoCode = await PromoCode.findById(promoCode._id)
      .populate("createdBy", "fullName email")
      .populate("applicableProperties", "title shortId");

    res.status(201).json({
      message: "Promo code created successfully",
      promoCode: populatedPromoCode
    });
  } catch (error) {
    console.error("Error creating promo code:", error);
    if (error.code === 11000) {
      return res.status(400).json({ 
        message: "Promo code already exists" 
      });
    }
    res.status(500).json({ 
      message: "Failed to create promo code",
      error: error.message 
    });
  }
};

// Update promo code
export const updatePromoCode = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      code,
      nameEn,
      nameAr,
      descriptionEn,
      descriptionAr,
      discountType,
      discountValue,
      maxDiscountAmount,
      minimumAmount,
      maxUses,
      maxUsesPerUser,
      validFrom,
      validUntil,
      applicablePropertyTypes,
      applicableProperties,
      isActive
    } = req.body;

    const promoCode = await PromoCode.findById(id);
    if (!promoCode) {
      return res.status(404).json({ message: "Promo code not found" });
    }

    // Update fields
    if (code !== undefined && code.trim() !== promoCode.code) {
      // Check if new code already exists
      const existingCode = await PromoCode.findOne({ 
        code: code.toUpperCase().trim(),
        _id: { $ne: id }
      });
      if (existingCode) {
        return res.status(400).json({ 
          message: "Promo code already exists" 
        });
      }
      promoCode.code = code.toUpperCase().trim();
    }
    
    if (nameEn !== undefined) promoCode.name.en = nameEn.trim();
    if (nameAr !== undefined) promoCode.name.ar = nameAr.trim();
    if (descriptionEn !== undefined) promoCode.description.en = descriptionEn.trim();
    if (descriptionAr !== undefined) promoCode.description.ar = descriptionAr.trim();
    if (discountType !== undefined) {
      if (!["percentage", "fixed"].includes(discountType)) {
        return res.status(400).json({ message: "Invalid discount type" });
      }
      promoCode.discountType = discountType;
    }
    if (discountValue !== undefined) {
      const value = parseFloat(discountValue);
      if (value < 0) {
        return res.status(400).json({ message: "Discount value must be greater than or equal to 0" });
      }
      if (promoCode.discountType === "percentage" && value > 100) {
        return res.status(400).json({ message: "Percentage discount cannot exceed 100" });
      }
      promoCode.discountValue = value;
    }
    if (maxDiscountAmount !== undefined) promoCode.maxDiscountAmount = maxDiscountAmount ? parseFloat(maxDiscountAmount) : undefined;
    if (minimumAmount !== undefined) promoCode.minimumAmount = parseFloat(minimumAmount) || 0;
    if (maxUses !== undefined) promoCode.maxUses = maxUses ? parseInt(maxUses) : undefined;
    if (maxUsesPerUser !== undefined) promoCode.maxUsesPerUser = parseInt(maxUsesPerUser) || 1;
    if (validFrom !== undefined) promoCode.validFrom = new Date(validFrom);
    if (validUntil !== undefined) promoCode.validUntil = new Date(validUntil);
    if (applicablePropertyTypes !== undefined) {
      promoCode.applicablePropertyTypes = Array.isArray(applicablePropertyTypes) ? applicablePropertyTypes : [];
    }
    if (applicableProperties !== undefined) {
      promoCode.applicableProperties = Array.isArray(applicableProperties)
        ? applicableProperties.map(id => mongoose.Types.ObjectId.isValid(id) ? id : null).filter(Boolean)
        : [];
    }
    if (isActive !== undefined) promoCode.isActive = isActive;

    // Validate dates
    if (promoCode.validUntil <= promoCode.validFrom) {
      return res.status(400).json({ 
        message: "Valid until date must be after valid from date" 
      });
    }

    await promoCode.save();

    const populatedPromoCode = await PromoCode.findById(promoCode._id)
      .populate("createdBy", "fullName email")
      .populate("applicableProperties", "title shortId");

    res.status(200).json({
      message: "Promo code updated successfully",
      promoCode: populatedPromoCode
    });
  } catch (error) {
    console.error("Error updating promo code:", error);
    if (error.code === 11000) {
      return res.status(400).json({ 
        message: "Promo code already exists" 
      });
    }
    res.status(500).json({ 
      message: "Failed to update promo code",
      error: error.message 
    });
  }
};

// Delete promo code
export const deletePromoCode = async (req, res) => {
  try {
    const { id } = req.params;
    const promoCode = await PromoCode.findById(id);
    
    if (!promoCode) {
      return res.status(404).json({ message: "Promo code not found" });
    }

    await PromoCode.findByIdAndDelete(id);

    res.status(200).json({
      message: "Promo code deleted successfully"
    });
  } catch (error) {
    console.error("Error deleting promo code:", error);
    res.status(500).json({ 
      message: "Failed to delete promo code",
      error: error.message 
    });
  }
};

/**
 * GET ALL AVAILABLE ROLES
 * Super Admin can view all available roles for user creation
 */
export const getAvailableRoles = async (req, res) => {
  try {
    const roles = await Role.find()
      .select("name permissions")
      .sort({ name: 1 })
      .lean();

    // Filter out Property Owner role (has separate registration)
    const filteredRoles = roles.filter(role => 
      role.name !== "Property Owner" && role.name !== "Property_Owner"
    );

    res.status(200).json({
      message: "Available roles retrieved successfully",
      count: filteredRoles.length,
      roles: filteredRoles
    });
  } catch (error) {
    console.error("Error fetching roles:", error);
    res.status(500).json({ 
      message: "Failed to fetch roles",
      error: error.message 
    });
  }
};

// ===== AMENITIES MANAGEMENT (Super Admin ONLY) =====

/**
 * GET ALL AMENITIES
 * Super Admin can view all amenities (including inactive)
 * Property Owners can view only active amenities
 */
export const getAllAmenities = async (req, res) => {
  try {
    const isSuperAdmin = req.user && (req.user.role === "Super_Admin" || req.user.role === "Super Admin");
    
    // Super Admin sees all, others see only active
    const filter = isSuperAdmin ? {} : { isActive: true };
    
    const amenities = await Amenity.find(filter).sort({ createdAt: -1 });
    res.status(200).json({
      success: true,
      data: amenities
    });
  } catch (error) {
    console.error("Error fetching amenities:", error);
    res.status(500).json({ 
      message: "Failed to fetch amenities",
      error: error.message 
    });
  }
};

/**
 * CREATE AMENITY
 * Super Admin can create new amenities
 */
export const createAmenity = async (req, res) => {
  try {
    // Only Super Admin can create amenities
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can create amenities" 
      });
    }

    const { nameEn, nameAr } = req.body;

    if (!nameEn || !nameAr) {
      return res.status(400).json({
        message: "Amenity name in both English and Arabic is required"
      });
    }

    const amenity = new Amenity({
      name: {
        en: nameEn.trim(),
        ar: nameAr.trim()
      }
    });

    await amenity.save();

    res.status(201).json({
      success: true,
      message: "Amenity created successfully",
      data: amenity
    });
  } catch (error) {
    console.error("Error creating amenity:", error);
    res.status(500).json({ 
      message: "Failed to create amenity",
      error: error.message 
    });
  }
};

/**
 * UPDATE AMENITY
 * Super Admin can update amenities
 */
export const updateAmenity = async (req, res) => {
  try {
    // Only Super Admin can update amenities
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can update amenities" 
      });
    }

    const { id } = req.params;
    const { nameEn, nameAr, isActive } = req.body;

    const amenity = await Amenity.findById(id);
    if (!amenity) {
      return res.status(404).json({ message: "Amenity not found" });
    }

    if (nameEn !== undefined) amenity.name.en = nameEn.trim();
    if (nameAr !== undefined) amenity.name.ar = nameAr.trim();
    if (isActive !== undefined) amenity.isActive = isActive;
    amenity.updatedAt = new Date();

    await amenity.save();

    res.status(200).json({
      success: true,
      message: "Amenity updated successfully",
      data: amenity
    });
  } catch (error) {
    console.error("Error updating amenity:", error);
    res.status(500).json({ 
      message: "Failed to update amenity",
      error: error.message 
    });
  }
};

/**
 * DELETE AMENITY
 * Super Admin can delete amenities
 */
export const deleteAmenity = async (req, res) => {
  try {
    // Only Super Admin can delete amenities
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can delete amenities" 
      });
    }

    const { id } = req.params;

    const amenity = await Amenity.findById(id);
    if (!amenity) {
      return res.status(404).json({ message: "Amenity not found" });
    }

    await Amenity.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Amenity deleted successfully"
    });
  } catch (error) {
    console.error("Error deleting amenity:", error);
    res.status(500).json({ 
      message: "Failed to delete amenity",
      error: error.message 
    });
  }
};

// ===== CRITERIA MANAGEMENT (Super Admin ONLY) =====

/**
 * GET ALL CRITERIA
 * Super Admin can view all criteria (including inactive)
 * Property Owners can view only active criteria (without prices)
 */
export const getAllCriteria = async (req, res) => {
  try {
    const isSuperAdmin = req.user && (req.user.role === "Super_Admin" || req.user.role === "Super Admin");
    
    // Super Admin sees all, others see only active
    const filter = isSuperAdmin ? {} : { isActive: true };
    
    const criteria = await Criteria.find(filter).sort({ createdAt: -1 });
    
    // For property owners, exclude prices but include quantifiable (needed for quantity input)
    const criteriaData = isSuperAdmin 
      ? criteria 
      : criteria.map(c => ({
          _id: c._id,
          name: c.name,
          category: c.category,
          quantifiable: c.quantifiable,
          isActive: c.isActive,
          createdAt: c.createdAt,
          updatedAt: c.updatedAt
          // Exclude propertyOwnerPrice and clientPrice
        }));
    
    res.status(200).json({
      success: true,
      data: criteriaData
    });
  } catch (error) {
    console.error("Error fetching criteria:", error);
    res.status(500).json({ 
      message: "Failed to fetch criteria",
      error: error.message 
    });
  }
};

/**
 * CREATE CRITERIA
 * Super Admin can create new criteria
 */
export const createCriteria = async (req, res) => {
  try {
    // Only Super Admin can create criteria
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can create criteria" 
      });
    }

    const { nameEn, nameAr, categoryEn, categoryAr, propertyOwnerPrice, clientPrice, quantifiable } = req.body;

    if (!nameEn || !nameAr) {
      return res.status(400).json({
        message: "Criteria name in both English and Arabic is required"
      });
    }

    const criteria = new Criteria({
      name: {
        en: nameEn.trim(),
        ar: nameAr.trim()
      },
      category: categoryEn || categoryAr ? {
        en: categoryEn?.trim() || "",
        ar: categoryAr?.trim() || ""
      } : undefined,
      propertyOwnerPrice: propertyOwnerPrice !== undefined && propertyOwnerPrice !== null && propertyOwnerPrice !== "" ? Number(propertyOwnerPrice) : undefined,
      clientPrice: clientPrice !== undefined && clientPrice !== null && clientPrice !== "" ? Number(clientPrice) : undefined,
      quantifiable: quantifiable === true || quantifiable === "true"
    });

    await criteria.save();

    res.status(201).json({
      success: true,
      message: "Criteria created successfully",
      data: criteria
    });
  } catch (error) {
    console.error("Error creating criteria:", error);
    res.status(500).json({ 
      message: "Failed to create criteria",
      error: error.message 
    });
  }
};

/**
 * UPDATE CRITERIA
 * Super Admin can update criteria
 */
export const updateCriteria = async (req, res) => {
  try {
    // Only Super Admin can update criteria
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can update criteria" 
      });
    }

    const { id } = req.params;
    const { nameEn, nameAr, categoryEn, categoryAr, propertyOwnerPrice, clientPrice, quantifiable, isActive } = req.body;

    const criteria = await Criteria.findById(id);
    if (!criteria) {
      return res.status(404).json({ message: "Criteria not found" });
    }

    if (nameEn !== undefined) criteria.name.en = nameEn.trim();
    if (nameAr !== undefined) criteria.name.ar = nameAr.trim();
    if (categoryEn !== undefined) {
      criteria.category = criteria.category || { en: "", ar: "" };
      criteria.category.en = categoryEn.trim();
    }
    if (categoryAr !== undefined) {
      criteria.category = criteria.category || { en: "", ar: "" };
      criteria.category.ar = categoryAr.trim();
    }
    if (propertyOwnerPrice !== undefined) {
      criteria.propertyOwnerPrice = propertyOwnerPrice !== null && propertyOwnerPrice !== "" ? Number(propertyOwnerPrice) : undefined;
    }
    if (clientPrice !== undefined) {
      criteria.clientPrice = clientPrice !== null && clientPrice !== "" ? Number(clientPrice) : undefined;
    }
    if (quantifiable !== undefined) criteria.quantifiable = quantifiable === true || quantifiable === "true";
    if (isActive !== undefined) criteria.isActive = isActive;
    criteria.updatedAt = new Date();

    await criteria.save();

    res.status(200).json({
      success: true,
      message: "Criteria updated successfully",
      data: criteria
    });
  } catch (error) {
    console.error("Error updating criteria:", error);
    res.status(500).json({ 
      message: "Failed to update criteria",
      error: error.message 
    });
  }
};

/**
 * DELETE CRITERIA
 * Super Admin can delete criteria
 */
export const deleteCriteria = async (req, res) => {
  try {
    // Only Super Admin can delete criteria
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({ 
        message: "Forbidden: Only Super Admin can delete criteria" 
      });
    }

    const { id } = req.params;

    const criteria = await Criteria.findById(id);
    if (!criteria) {
      return res.status(404).json({ message: "Criteria not found" });
    }

    await Criteria.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Criteria deleted successfully"
    });
  } catch (error) {
    console.error("Error deleting criteria:", error);
    res.status(500).json({ 
      message: "Failed to delete criteria",
      error: error.message 
    });
  }
};

// ===== PROPERTY CLOSURE REQUEST MANAGEMENT (Admin & Super Admin) =====

/**
 * Helper function to validate closure request constraints
 * (Same as in propertyOwner.controller.js but accessible here)
 */
const validateClosureRequestConstraints = async (propertyId, startDate, endDate, excludeRequestId = null) => {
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
  }).populate("client", "fullName email").lean();

  if (conflictingReservations.length > 0) {
    validationResults.hasBookingConflicts = true;
    validationResults.conflictingReservations = conflictingReservations;
  }

  return validationResults;
};

/**
 * GET ALL CLOSURE REQUESTS
 * Admin and Super Admin can view all closure requests
 */
export const getAllClosureRequests = async (req, res) => {
  try {
    const { status, propertyId } = req.query;
    
    const filter = {};
    if (status) filter.status = status;
    if (propertyId) filter.property = propertyId;

    const closureRequests = await PropertyClosureRequest.find(filter)
      .populate("property", "title shortId owner")
      .populate("propertyOwner", "fullName email phone")
      .populate("reviewedBy", "fullName email")
      .populate("validationResults.conflictingReservations", "reservationNumber checkInDate checkOutDate client")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Closure requests retrieved successfully",
      requests: closureRequests,
      count: closureRequests.length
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
 * GET CLOSURE REQUEST BY ID
 * Admin and Super Admin can view a specific closure request
 */
export const getClosureRequestById = async (req, res) => {
  try {
    const { id } = req.params;

    const closureRequest = await PropertyClosureRequest.findById(id)
      .populate("property", "title shortId owner packages")
      .populate("propertyOwner", "fullName email phone")
      .populate("reviewedBy", "fullName email")
      .populate({
        path: "validationResults.conflictingReservations",
        select: "reservationNumber checkInDate checkOutDate status",
        populate: {
          path: "client",
          select: "fullName email phone"
        }
      })
      .lean();

    if (!closureRequest) {
      return res.status(404).json({ message: "Closure request not found" });
    }

    // Re-validate constraints to get fresh validation results
    const freshValidation = await validateClosureRequestConstraints(
      closureRequest.property._id || closureRequest.property,
      closureRequest.startDate,
      closureRequest.endDate,
      closureRequest._id
    );

    res.status(200).json({
      message: "Closure request retrieved successfully",
      request: closureRequest,
      validationResults: freshValidation
    });
  } catch (error) {
    console.error("Error fetching closure request:", error);
    res.status(500).json({
      message: "Failed to fetch closure request",
      error: error.message
    });
  }
};

/**
 * APPROVE CLOSURE REQUEST
 * Admin and Super Admin can approve closure requests
 */
export const approveClosureRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body;

    const closureRequest = await PropertyClosureRequest.findById(id);
    if (!closureRequest) {
      return res.status(404).json({ message: "Closure request not found" });
    }

    if (closureRequest.status !== "Pending") {
      return res.status(400).json({
        message: `Cannot approve a ${closureRequest.status.toLowerCase()} request`
      });
    }

    // Re-validate constraints before approving
    const validationResults = await validateClosureRequestConstraints(
      closureRequest.property,
      closureRequest.startDate,
      closureRequest.endDate,
      closureRequest._id
    );

    // Check if any constraints are violated
    if (validationResults.exceedsMaxDaysPerYear) {
      return res.status(400).json({
        message: `Cannot approve: Total closure days for this year would exceed the maximum (${validationResults.maxDaysPerYear} days). Current total: ${validationResults.totalClosureDaysThisYear} days`,
        validationResults
      });
    }

    if (validationResults.hasBookingConflicts) {
      return res.status(400).json({
        message: `Cannot approve: There are existing bookings during the requested closure period`,
        validationResults
      });
    }

    // Update closure request
    closureRequest.status = "Approved";
    closureRequest.reviewedBy = req.user.id;
    closureRequest.reviewedAt = new Date();
    closureRequest.adminNotes = adminNotes || "";
    closureRequest.validationResults = validationResults;

    await closureRequest.save();

    const closureStart = new Date(closureRequest.startDate);
    closureStart.setHours(0, 0, 0, 0);
    const closureEnd = new Date(closureRequest.endDate);
    closureEnd.setHours(23, 59, 59, 999);

    const property = await Property.findById(closureRequest.property).populate("packages");
    if (property) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (closureStart <= today) {
        if (property.status === "Active" || property.status === "Approved") {
          property.statusBeforeClosure = property.status;
          property.status = "OnClosure";
        } else if (property.status !== "OnClosure" && property.status !== "Closed") {
          property.statusBeforeClosure = property.status;
          property.status = "OnClosure";
        }
      }

      // If closure overlaps any package dates, remove those packages from the property (package must be booked as a whole)
      if (property.packages && property.packages.length > 0) {
        const toRemove = [];
        for (const pkg of property.packages) {
          if (!pkg.selectedDates || !Array.isArray(pkg.selectedDates)) continue;
          const overlaps = pkg.selectedDates.some((d) => {
            const day = new Date(d);
            day.setHours(0, 0, 0, 0);
            return day >= closureStart && day <= closureEnd;
          });
          if (overlaps) toRemove.push(pkg._id);
        }
        if (toRemove.length > 0) {
          property.packages = property.packages.filter((p) => !toRemove.includes(p._id));
          for (const pkgId of toRemove) {
            await Package.findByIdAndUpdate(pkgId, { $pull: { properties: closureRequest.property } });
          }
        }
      }

      await property.save();
    }

    await closureRequest.populate([
      { path: "property", select: "title shortId owner status" },
      { path: "propertyOwner", select: "fullName email phone" },
      { path: "reviewedBy", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Closure request approved successfully",
      request: closureRequest
    });
  } catch (error) {
    console.error("Error approving closure request:", error);
    res.status(500).json({
      message: "Failed to approve closure request",
      error: error.message
    });
  }
};

/**
 * REJECT CLOSURE REQUEST
 * Admin and Super Admin can reject closure requests
 */
export const rejectClosureRequest = async (req, res) => {
  try {
    const { id } = req.params;
    const { adminNotes } = req.body;

    if (!adminNotes || !adminNotes.trim()) {
      return res.status(400).json({
        message: "Admin notes are required when rejecting a closure request"
      });
    }

    const closureRequest = await PropertyClosureRequest.findById(id);
    if (!closureRequest) {
      return res.status(404).json({ message: "Closure request not found" });
    }

    if (closureRequest.status !== "Pending") {
      return res.status(400).json({
        message: `Cannot reject a ${closureRequest.status.toLowerCase()} request`
      });
    }

    // Re-validate to show why it was rejected
    const validationResults = await validateClosureRequestConstraints(
      closureRequest.property,
      closureRequest.startDate,
      closureRequest.endDate,
      closureRequest._id
    );

    // Update closure request
    closureRequest.status = "Rejected";
    closureRequest.reviewedBy = req.user.id;
    closureRequest.reviewedAt = new Date();
    closureRequest.adminNotes = adminNotes.trim();
    closureRequest.validationResults = validationResults;

    await closureRequest.save();

    // Property status remains unchanged when closure is rejected

    await closureRequest.populate([
      { path: "property", select: "title shortId owner status" },
      { path: "propertyOwner", select: "fullName email phone" },
      { path: "reviewedBy", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Closure request rejected successfully",
      request: closureRequest
    });
  } catch (error) {
    console.error("Error rejecting closure request:", error);
    res.status(500).json({
      message: "Failed to reject closure request",
      error: error.message
    });
  }
};

/**
 * END CLOSURE EARLY (cut closure days)
 * Admin/Super Admin can shorten an approved closure so the property returns to available sooner.
 * Updates endDate and numberOfDays; closure day count for the year is recalculated from the new end date.
 */
export const endClosureEarly = async (req, res) => {
  try {
    const { id } = req.params;
    const { endDate: newEndDateStr } = req.body;

    if (!newEndDateStr) {
      return res.status(400).json({ message: "endDate is required in the request body" });
    }

    const closureRequest = await PropertyClosureRequest.findById(id);
    if (!closureRequest) {
      return res.status(404).json({ message: "Closure request not found" });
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
      { path: "propertyOwner", select: "fullName email phone" },
      { path: "reviewedBy", select: "fullName email" }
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

// ===== EARLY CHECKOUT SETTINGS & REQUESTS (Super Admin) =====

const defaultEarlyCheckoutSettings = {
  feeType: "percentage",
  feeValue: 10,
  refundDaysMin: 10,
  refundDaysMax: 14
};

/** GET early checkout settings (Super Admin) */
export const getEarlyCheckoutSettings = async (req, res) => {
  try {
    const doc = await SystemSettings.findOne({ key: "earlyCheckout" }).lean();
    const value = doc?.value || defaultEarlyCheckoutSettings;
    res.status(200).json({
      feeType: value.feeType ?? defaultEarlyCheckoutSettings.feeType,
      feeValue: value.feeValue ?? defaultEarlyCheckoutSettings.feeValue,
      refundDaysMin: value.refundDaysMin ?? defaultEarlyCheckoutSettings.refundDaysMin,
      refundDaysMax: value.refundDaysMax ?? defaultEarlyCheckoutSettings.refundDaysMax
    });
  } catch (error) {
    console.error("Error fetching early checkout settings:", error);
    res.status(500).json({ message: "Failed to fetch settings", error: error.message });
  }
};

/** PATCH early checkout settings (Super Admin) */
export const updateEarlyCheckoutSettings = async (req, res) => {
  try {
    const { feeType, feeValue, refundDaysMin, refundDaysMax } = req.body;
    let doc = await SystemSettings.findOne({ key: "earlyCheckout" });
    const current = doc?.value ? { ...defaultEarlyCheckoutSettings, ...doc.value } : { ...defaultEarlyCheckoutSettings };
    if (feeType !== undefined) current.feeType = feeType === "fixed" ? "fixed" : "percentage";
    if (typeof feeValue === "number") current.feeValue = Math.max(0, feeValue);
    if (typeof refundDaysMin === "number") current.refundDaysMin = Math.max(0, refundDaysMin);
    if (typeof refundDaysMax === "number") current.refundDaysMax = Math.max(0, refundDaysMax);

    if (!doc) {
      doc = new SystemSettings({ key: "earlyCheckout", value: current });
      await doc.save();
    } else {
      doc.value = current;
      await doc.save();
    }
    res.status(200).json({
      message: "Early checkout settings updated",
      feeType: doc.value.feeType,
      feeValue: doc.value.feeValue,
      refundDaysMin: doc.value.refundDaysMin,
      refundDaysMax: doc.value.refundDaysMax
    });
  } catch (error) {
    console.error("Error updating early checkout settings:", error);
    res.status(500).json({ message: "Failed to update settings", error: error.message });
  }
};

// ===== LATE CHECKOUT SETTINGS (Super Admin) =====

const defaultLateCheckoutSettings = {
  feeType: "percentage",
  feeValue: 10
};

const defaultCancellationPolicySettings = {
  feeType: "percentage",
  feeValue: 10
};

/** GET late checkout settings (Super Admin) */
export const getLateCheckoutSettings = async (req, res) => {
  try {
    const doc = await SystemSettings.findOne({ key: "lateCheckout" }).lean();
    const value = doc?.value || defaultLateCheckoutSettings;
    res.status(200).json({
      feeType: value.feeType ?? defaultLateCheckoutSettings.feeType,
      feeValue: value.feeValue ?? defaultLateCheckoutSettings.feeValue
    });
  } catch (error) {
    console.error("Error fetching late checkout settings:", error);
    res.status(500).json({ message: "Failed to fetch settings", error: error.message });
  }
};

/** PATCH late checkout settings (Super Admin) */
export const updateLateCheckoutSettings = async (req, res) => {
  try {
    const { feeType, feeValue } = req.body;
    let doc = await SystemSettings.findOne({ key: "lateCheckout" });
    const current = doc?.value ? { ...defaultLateCheckoutSettings, ...doc.value } : { ...defaultLateCheckoutSettings };
    if (feeType !== undefined) current.feeType = feeType === "fixed" ? "fixed" : "percentage";
    if (typeof feeValue === "number") current.feeValue = Math.max(0, feeValue);

    if (!doc) {
      doc = new SystemSettings({ key: "lateCheckout", value: current });
      await doc.save();
    } else {
      doc.value = current;
      await doc.save();
    }
    res.status(200).json({
      message: "Late checkout settings updated",
      feeType: doc.value.feeType,
      feeValue: doc.value.feeValue
    });
  } catch (error) {
    console.error("Error updating late checkout settings:", error);
    res.status(500).json({ message: "Failed to update settings", error: error.message });
  }
};

/** GET cancellation policy settings (Super Admin) */
export const getCancellationPolicySettings = async (req, res) => {
  try {
    const doc = await SystemSettings.findOne({ key: "cancellationPolicy" }).lean();
    const value = doc?.value || defaultCancellationPolicySettings;
    res.status(200).json({
      feeType: value.feeType ?? defaultCancellationPolicySettings.feeType,
      feeValue: value.feeValue ?? defaultCancellationPolicySettings.feeValue
    });
  } catch (error) {
    console.error("Error fetching cancellation policy settings:", error);
    res.status(500).json({ message: "Failed to fetch settings", error: error.message });
  }
};

/** PATCH cancellation policy settings (Super Admin) */
export const updateCancellationPolicySettings = async (req, res) => {
  try {
    const { feeType, feeValue } = req.body;
    let doc = await SystemSettings.findOne({ key: "cancellationPolicy" });
    const current = doc?.value ? { ...defaultCancellationPolicySettings, ...doc.value } : { ...defaultCancellationPolicySettings };
    if (feeType !== undefined) current.feeType = feeType === "fixed" ? "fixed" : "percentage";
    if (typeof feeValue === "number") current.feeValue = Math.max(0, feeValue);

    if (!doc) {
      doc = new SystemSettings({ key: "cancellationPolicy", value: current });
      await doc.save();
    } else {
      doc.value = current;
      await doc.save();
    }
    res.status(200).json({
      message: "Cancellation policy settings updated",
      feeType: doc.value.feeType,
      feeValue: doc.value.feeValue
    });
  } catch (error) {
    console.error("Error updating cancellation policy settings:", error);
    res.status(500).json({ message: "Failed to update settings", error: error.message });
  }
};

/** GET list of early checkout requests (by-days, pending) – Super Admin */
export const getEarlyCheckoutRequests = async (req, res) => {
  try {
    const { status } = req.query; // optional: pending | approved | rejected
    const filter = { "earlyCheckout.type": "byDays" };
    if (status) filter["earlyCheckout.status"] = status;
    const reservations = await Reservation.find(filter)
      .populate("property", "title shortId")
      .populate("client", "fullName email phone")
      .sort({ "earlyCheckout.requestedAt": -1 })
      .lean();
    const requests = reservations.map((r) => ({
      reservationId: r._id,
      reservationNumber: r.reservationNumber,
      property: r.property,
      client: r.client,
      originalCheckOutDate: r.earlyCheckout?.originalCheckOutDate,
      requestedCheckOutDate: r.earlyCheckout?.requestedCheckOutDate,
      requestedAt: r.earlyCheckout?.requestedAt,
      status: r.earlyCheckout?.status,
      calculatedFeeAmount: r.earlyCheckout?.calculatedFeeAmount,
      calculatedRefundAmount: r.earlyCheckout?.calculatedRefundAmount,
      feeAmount: r.earlyCheckout?.feeAmount,
      refundAmount: r.earlyCheckout?.refundAmount
    }));
    res.status(200).json({ requests });
  } catch (error) {
    console.error("Error fetching early checkout requests:", error);
    res.status(500).json({ message: "Failed to fetch requests", error: error.message });
  }
};

/** PATCH approve early checkout by-days request – Super Admin; optional body: { feeAmount?, refundAmount? } */
export const approveEarlyCheckoutRequest = async (req, res) => {
  try {
    const { reservationId } = req.params;
    const { feeAmount: overrideFee, refundAmount: overrideRefund } = req.body;
    if (!reservationId || !mongoose.Types.ObjectId.isValid(reservationId)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(reservationId)
      .populate("property", "price insurancePrice")
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    if (!reservation.earlyCheckout || reservation.earlyCheckout.type !== "byDays" || reservation.earlyCheckout.status !== "pending") {
      return res.status(400).json({ message: "No pending early checkout by-days request for this reservation" });
    }
    const newCheckOut = new Date(reservation.earlyCheckout.requestedCheckOutDate);
    const checkIn = new Date(reservation.checkInDate);
    const property = await Property.findById(reservation.property._id || reservation.property);
    reservation.checkOutDate = newCheckOut;
    const numberOfNights = Math.ceil((newCheckOut - checkIn) / (1000 * 60 * 60 * 24));
    const pricePerNight = property?.price || reservation.pricing?.pricePerNight || 0;
    const subtotal = pricePerNight * numberOfNights;
    const insurancePrice = property?.insurancePrice ?? reservation.pricing?.insurancePrice ?? 0;
    reservation.pricing.numberOfNights = numberOfNights;
    reservation.pricing.pricePerNight = pricePerNight;
    reservation.pricing.subtotal = subtotal;
    reservation.pricing.totalBeforeTax = Math.max(0, subtotal + insurancePrice - (reservation.pricing.discountAmount || 0) + (reservation.pricing.earlyCheckInFee || 0) + (reservation.pricing.lateCheckOutFee || 0));
    reservation.pricing.totalAmount = reservation.pricing.totalBeforeTax + (reservation.pricing.taxAmount || 0);

    reservation.earlyCheckout.status = "approved";
    reservation.earlyCheckout.approvedBy = req.user.id;
    reservation.earlyCheckout.approvedAt = new Date();
    reservation.earlyCheckout.completedAt = new Date();
    if (typeof overrideFee === "number" && overrideFee >= 0) reservation.earlyCheckout.feeAmount = overrideFee;
    if (typeof overrideRefund === "number" && overrideRefund >= 0) reservation.earlyCheckout.refundAmount = overrideRefund;

    await reservation.save();

    if (reservation.client?.email) {
      try {
        const settings = await SystemSettings.findOne({ key: "earlyCheckout" }).lean();
        const v = settings?.value || {};
        const days = `${v.refundDaysMin ?? 10}–${v.refundDaysMax ?? 14}`;
        await sendNotificationEmail({
          to: reservation.client.email,
          subject: `Early checkout approved – ${reservation.reservationNumber}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px;">
              <h2>Early Checkout Approved</h2>
              <p>Your request to check out early (by days) has been approved.</p>
              <p><strong>Reservation:</strong> ${reservation.reservationNumber}</p>
              <p><strong>New check-out date:</strong> ${newCheckOut.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
              <p><strong>Fee applied:</strong> ${reservation.earlyCheckout.feeAmount} EGP</p>
              <p><strong>Refund amount:</strong> ${reservation.earlyCheckout.refundAmount} EGP (to be processed within ${days} business days)</p>
            </div>
          `
        });
      } catch (e) {
        console.error("Error sending approval email to client:", e);
      }
    }

    res.status(200).json({
      message: "Early checkout request approved. Reservation dates and pricing updated. Agent has been notified.",
      reservation
    });
  } catch (error) {
    console.error("Error approving early checkout request:", error);
    res.status(500).json({ message: "Failed to approve request", error: error.message });
  }
};

/** PATCH reject early checkout by-days request – Super Admin; body: { rejectionReason? } */
export const rejectEarlyCheckoutRequest = async (req, res) => {
  try {
    const { reservationId } = req.params;
    const { rejectionReason } = req.body || {};
    if (!reservationId || !mongoose.Types.ObjectId.isValid(reservationId)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(reservationId)
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    if (!reservation.earlyCheckout || reservation.earlyCheckout.type !== "byDays" || reservation.earlyCheckout.status !== "pending") {
      return res.status(400).json({ message: "No pending early checkout by-days request for this reservation" });
    }
    reservation.earlyCheckout.status = "rejected";
    reservation.earlyCheckout.rejectedBy = req.user.id;
    reservation.earlyCheckout.rejectedAt = new Date();
    reservation.earlyCheckout.rejectionReason = rejectionReason || "";
    await reservation.save();

    if (reservation.client?.email) {
      try {
        await sendNotificationEmail({
          to: reservation.client.email,
          subject: `Early checkout request update – ${reservation.reservationNumber}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px;">
              <h2>Early Checkout Request Update</h2>
              <p>Your request to check out early (by days) could not be approved.</p>
              <p><strong>Reservation:</strong> ${reservation.reservationNumber}</p>
              ${rejectionReason ? `<p><strong>Reason:</strong> ${rejectionReason}</p>` : ""}
            </div>
          `
        });
      } catch (e) {
        console.error("Error sending rejection email to client:", e);
      }
    }

    res.status(200).json({
      message: "Early checkout request rejected",
      reservation
    });
  } catch (error) {
    console.error("Error rejecting early checkout request:", error);
    res.status(500).json({ message: "Failed to reject request", error: error.message });
  }
};

