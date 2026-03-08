// src/api/admin/propertyManagement.controller.js
import Property from "../../models/Property.js";
import User from "../../models/User.js";
import Role from "../../models/Role.js";
import PropertyOwner from "../../models/PropertyOwner.js";

/**
 * GET ALL PENDING PROPERTIES
 * Admin can view all properties with pending status
 */
export const getPendingProperties = async (req, res) => {
  try {
    const pendingProperties = await Property.find({ status: { $in: ["Pending", "Request_Submission"] } })
      .populate("owner", "fullName email phone")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Pending properties retrieved successfully",
      count: pendingProperties.length,
      properties: pendingProperties
    });
  } catch (error) {
    console.error("Error fetching pending properties:", error);
    res.status(500).json({ 
      message: "Failed to fetch pending properties",
      error: error.message 
    });
  }
};

/**
 * GET ALL PROPERTIES (with filters)
 * Admin can view all properties with optional filters
 */
export const getAllPropertiesForAdmin = async (req, res) => {
  try {
    const { status, propertyType, city, featured, readyForInspector } = req.query;
    const filter = {};

    if (status) filter.status = status;
    if (propertyType) filter.propertyType = propertyType;
    if (city) filter.city = city;
    if (featured !== undefined) filter.featured = featured === "true";
    if (readyForInspector === "true") filter.readyForInspector = true;
    if (readyForInspector === "false") filter.readyForInspector = false;

    const properties = await Property.find(filter)
      .populate("owner", "fullName email phone")
      .populate("assignedInspector", "fullName email")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Properties retrieved successfully",
      count: properties.length,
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
 * GET PROPERTY BY ID (Admin view)
 */
export const getPropertyByIdForAdmin = async (req, res) => {
  try {
    const { id } = req.params;

    // Validate that id is a valid MongoDB ObjectId
    // This prevents routes like "ready-for-approval" from being treated as IDs
    // Special routes like "ready-for-approval" should be handled by Super Admin routes
    if (!id || !id.match(/^[0-9a-fA-F]{24}$/)) {
      // Return 404 for special routes (they should be handled by Super Admin routes)
      // This prevents the CastError and allows the request to fail gracefully
      const specialRoutes = ["ready-for-approval", "status"];
      if (specialRoutes.includes(id)) {
        return res.status(404).json({ 
          message: "Route not found. This endpoint requires Super Admin access.",
          error: "Please use the Super Admin API endpoint for this route" 
        });
      }
      return res.status(400).json({ 
        message: "Invalid property ID format",
        error: "Property ID must be a valid MongoDB ObjectId" 
      });
    }

    const property = await Property.findById(id)
      .populate("owner", "fullName email phone")
      .populate("assignedInspector", "fullName email")
      .populate("assignedCheckInOutAgent", "fullName email phone companyNumber relevantPhoneNumbers")
      .lean();

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Fetch owner documents if owner exists
    let ownerDocuments = null;
    if (property.owner && property.owner._id) {
      const PropertyOwner = (await import("../../models/PropertyOwner.js")).default;
      const owner = await PropertyOwner.findById(property.owner._id)
        .select("officialDocuments documentBucket")
        .lean();
      
      if (owner) {
        ownerDocuments = {
          officialDocuments: owner.officialDocuments || [],
          documentBucket: owner.documentBucket || [],
        };
      }
    }

    res.status(200).json({
      message: "Property retrieved successfully",
      property: {
        ...property,
        ownerDocuments, // Add owner documents to response
      }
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
 * GET INSPECTOR CALENDAR
 * Admin can view an inspector's assigned inspections (calendar)
 */
export const getInspectorCalendar = async (req, res) => {
  try {
    const { inspectorId } = req.params;

    // Verify inspector exists and has Operations role
    const inspector = await User.findById(inspectorId).populate("role");
    if (!inspector) {
      return res.status(404).json({ message: "Inspector not found" });
    }

    const operationsRole = await Role.findOne({ name: "Operations" });
    if (!operationsRole || inspector.role._id.toString() !== operationsRole._id.toString()) {
      return res.status(400).json({ 
        message: "User is not an inspector (Operations role)" 
      });
    }

    // Get all inspections assigned to this inspector
    const inspections = await Property.find({
      assignedInspector: inspectorId,
      status: { $in: ["Inspection", "First_Inspection", "Inspection_Completed", "Inspection_Offer", "Second_Inspection"] }
    })
      .select("_id title address city inspectionDate inspectionLocation status")
      .sort({ inspectionDate: 1 })
      .lean();

    res.status(200).json({
      message: "Inspector calendar retrieved successfully",
      inspector: {
        id: inspector._id,
        fullName: inspector.fullName,
        email: inspector.email,
      },
      inspections: inspections.map(inspection => ({
        id: inspection._id,
        title: inspection.title,
        address: inspection.address,
        city: inspection.city,
        inspectionDate: inspection.inspectionDate,
        inspectionLocation: inspection.inspectionLocation,
        status: inspection.status,
      }))
    });
  } catch (error) {
    console.error("Error fetching inspector calendar:", error);
    res.status(500).json({ 
      message: "Failed to fetch inspector calendar",
      error: error.message 
    });
  }
};

/**
 * ASSIGN INSPECTOR AND SET INSPECTION DATE
 * Admin assigns an inspector (Operations team member) and sets inspection date and location
 * Includes validation to prevent double-booking
 */
export const assignInspector = async (req, res) => {
  try {
    const { id } = req.params;
    const { inspectorId, inspectionDate, inspectionLocation } = req.body;

    if (!inspectorId || !inspectionDate) {
      return res.status(400).json({ 
        message: "inspectorId and inspectionDate are required" 
      });
    }

    if (!inspectionLocation || inspectionLocation.trim().length === 0) {
      return res.status(400).json({ 
        message: "inspectionLocation is required" 
      });
    }

    // Find property and populate owner
    const property = await Property.findById(id).populate("owner", "fullName email phone");
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (!["Pending", "Request_Submission", "Second_Inspection"].includes(property.status)) {
      return res.status(400).json({ 
        message: `Cannot assign inspector. Property status is: ${property.status}` 
      });
    }

    // Verify inspector exists and has Operations role
    const inspector = await User.findById(inspectorId).populate("role");
    if (!inspector) {
      return res.status(404).json({ message: "Inspector not found" });
    }

    const operationsRole = await Role.findOne({ name: "Operations" });
    if (!operationsRole || inspector.role._id.toString() !== operationsRole._id.toString()) {
      return res.status(400).json({ 
        message: "Assigned user must have Operations role" 
      });
    }

    // Validate inspection date (should be in the future)
    const inspectionDateObj = new Date(inspectionDate);
    if (inspectionDateObj < new Date()) {
      return res.status(400).json({ 
        message: "Inspection date must be in the future" 
      });
    }

    // Check for double-booking: Find if inspector has another inspection at the same time
    // Use a 1-hour window for conflict detection (default inspection duration)
    const inspectionStartTime = new Date(inspectionDateObj);
    const inspectionEndTime = new Date(inspectionDateObj);
    inspectionEndTime.setHours(inspectionEndTime.getHours() + 1);

    // Get all existing inspections for this inspector
    const existingInspections = await Property.find({
      assignedInspector: inspectorId,
      _id: { $ne: id }, // Exclude current property
      status: { $in: ["Inspection", "First_Inspection", "Inspection_Completed", "Inspection_Offer", "Second_Inspection"] }
    }).lean();

    // Check for overlaps manually (since we need to check both start and end times)
    const conflictingInspections = existingInspections.filter((inspection) => {
      const existingStart = new Date(inspection.inspectionDate);
      const existingEnd = new Date(existingStart);
      existingEnd.setHours(existingEnd.getHours() + 1); // Assume 1-hour duration for existing inspections

      // Check if there's any overlap
      return (
        (inspectionStartTime >= existingStart && inspectionStartTime < existingEnd) ||
        (inspectionEndTime > existingStart && inspectionEndTime <= existingEnd) ||
        (inspectionStartTime <= existingStart && inspectionEndTime >= existingEnd)
      );
    });

    if (conflictingInspections.length > 0) {
      const conflictingInspection = conflictingInspections[0];
      const conflictingDate = new Date(conflictingInspection.inspectionDate);
      return res.status(400).json({ 
        message: `Inspector is already assigned to another inspection at ${conflictingDate.toLocaleString()}. Please choose a different time.`,
        conflictingInspection: {
          id: conflictingInspection._id,
          title: conflictingInspection.title,
          date: conflictingInspection.inspectionDate,
        }
      });
    }

    // Store owner info before save (in case populate is lost)
    const ownerInfo = property.owner;

    // Update property
    property.assignedInspector = inspectorId;
    property.inspectionDate = inspectionDateObj;
    property.inspectionLocation = inspectionLocation.trim();
    // First assignment: Pending/Request_Submission → First_Inspection; Second inspection: Second_Inspection stays
    if (["Pending", "Request_Submission"].includes(property.status)) {
      property.status = "First_Inspection";
    }
    await property.save();

    // Populate for response and emails (include companyNumber and phone for owner email)
    await property.populate("assignedInspector", "fullName email phone companyNumber");
    await property.populate("owner", "fullName email phone");
    
    // Use ownerInfo if populate didn't work
    if (!property.owner || typeof property.owner === 'string') {
      property.owner = ownerInfo;
    }

    // Send email notifications (only after scheduling is saved)
    try {
      const { sendNotificationEmail, getPropertyLink, buildHostAEmailHtml, getDisplayTitle, getDisplayAddress, getDisplayCity, getDisplayCountry, escapeHtml } = await import("../../utils/email.js");
      const propertyUrl = getPropertyLink(property._id.toString());
      const ownerLinkHtml = propertyUrl
        ? `<p style="margin: 24px 0;"><a href="${propertyUrl}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600;">View Property Details</a></p>`
        : "";

      // Format inspection date and time
      const formattedDate = inspectionDateObj.toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      const formattedTime = inspectionDateObj.toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });

      const isSecondInspection = property.status === "Second_Inspection";
      const inspectionLabel = isSecondInspection ? "Second inspection" : "Inspection";
      const inspectionLabelCap = isSecondInspection ? "Second Inspection" : "Inspection";

      const propTitle = getDisplayTitle(property);
      const locationStr = [getDisplayAddress(property), getDisplayCity(property), getDisplayCountry(property)].filter(Boolean).join(", ") || "—";
      const assignedInspector = property.assignedInspector || inspector;
      const inspectorCompanyNumber = assignedInspector?.companyNumber || inspector?.companyNumber || "—";
      const inspectorPhone = assignedInspector?.phone || inspector?.phone || "";

      // Email to Property Owner
      if (property.owner && property.owner.email) {
        const ownerBodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">We are pleased to inform you that an inspector has been assigned for the ${inspectionLabel} of your property listing.</p>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Property:</strong> ${escapeHtml(propTitle)}</p>
        <p style="margin: 8px 0;"><strong>Type:</strong> ${escapeHtml(property.propertyType ? property.propertyType.charAt(0).toUpperCase() + property.propertyType.slice(1) : "—")}</p>
        <p style="margin: 8px 0;"><strong>Location:</strong> ${escapeHtml(locationStr)}</p>
      </div>
      <div style="background-color: #f8f9fa; border-left: 4px solid #D5B577; padding: 20px; border-radius: 0 8px 8px 0; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>${inspectionLabelCap} Details</strong></p>
        <p style="margin: 8px 0;"><strong>Inspector:</strong> ${escapeHtml(inspector.fullName)}</p>
        <p style="margin: 8px 0;"><strong>Inspector company number:</strong> ${escapeHtml(inspectorCompanyNumber)}</p>
        ${inspectorPhone ? `<p style="margin: 8px 0;"><strong>Inspector phone:</strong> ${escapeHtml(inspectorPhone)}</p>` : ""}
        <p style="margin: 8px 0;"><strong>Date:</strong> ${escapeHtml(formattedDate)}</p>
        <p style="margin: 8px 0;"><strong>Time:</strong> ${escapeHtml(formattedTime)}</p>
        <p style="margin: 8px 0;"><strong>Location:</strong> ${escapeHtml(property.inspectionLocation)}</p>
      </div>
      <p style="margin: 0 0 20px; color: #555; font-size: 15px; line-height: 1.6;">The inspector will visit your property on the scheduled date and time. Please ensure the property is accessible and ready.</p>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">If you have any questions or need to reschedule, please contact our support team.</p>
      ${ownerLinkHtml}
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
        const ownerHtml = buildHostAEmailHtml({ titleSubtitle: `${inspectionLabelCap} - Inspector Assigned`, bodyHtml: ownerBodyHtml });
        await sendNotificationEmail({
          to: property.owner.email,
          subject: isSecondInspection ? `Second Inspection - Inspector Assigned - ${propTitle}` : `Inspector Assigned - ${propTitle}`,
          html: ownerHtml,
        });
        console.log(`✅ Inspector assignment email sent to property owner: ${property.owner.email}`);
        if (property.status === "First_Inspection") {
          const { sendStatusChangeEmail } = await import("../../utils/email.js");
          const nextAction = `Inspection scheduled: ${formattedDate} at ${formattedTime}. Inspector: ${inspector.fullName}.`;
          await sendStatusChangeEmail(property, "Request_Submission", "First_Inspection", nextAction);
        }
        // Second_Inspection: owner already received "Second Inspection - Inspector Assigned" email above; no extra status-change email.
      }

      // Email to Inspector
      if (inspector && inspector.email) {
        const inspectorBodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(inspector.fullName)},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">You have been assigned to conduct a ${inspectionLabel} for the following property. Please review the details below and prepare for the inspection.</p>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Property:</strong> ${escapeHtml(propTitle)}</p>
        <p style="margin: 8px 0;"><strong>Type:</strong> ${escapeHtml(property.propertyType ? property.propertyType.charAt(0).toUpperCase() + property.propertyType.slice(1) : "—")}</p>
        <p style="margin: 8px 0;"><strong>Address:</strong> ${escapeHtml(getDisplayAddress(property))}</p>
        <p style="margin: 8px 0;"><strong>City:</strong> ${escapeHtml(getDisplayCity(property)) || "—"}</p>
        <p style="margin: 8px 0;"><strong>Country:</strong> ${escapeHtml(getDisplayCountry(property)) || "—"}</p>
        <p style="margin: 8px 0;"><strong>Rooms:</strong> ${escapeHtml(String(property.rooms ?? "—"))}</p>
        <p style="margin: 8px 0;"><strong>Bathrooms:</strong> ${escapeHtml(String(property.bathrooms ?? "—"))}</p>
        ${property.price ? `<p style="margin: 8px 0;"><strong>Price per night:</strong> ${escapeHtml(String(property.price))} EGP</p>` : ""}
      </div>
      <div style="background-color: #f8f9fa; border-left: 4px solid #D5B577; padding: 20px; border-radius: 0 8px 8px 0; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>${inspectionLabelCap} schedule</strong></p>
        <p style="margin: 8px 0;"><strong>Date:</strong> ${escapeHtml(formattedDate)}</p>
        <p style="margin: 8px 0;"><strong>Time:</strong> ${escapeHtml(formattedTime)}</p>
        <p style="margin: 8px 0;"><strong>Location:</strong> ${escapeHtml(property.inspectionLocation)}</p>
      </div>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Property owner contact</strong></p>
        <p style="margin: 8px 0;"><strong>Name:</strong> ${escapeHtml(property.owner?.fullName || "—")}</p>
        <p style="margin: 8px 0;"><strong>Email:</strong> ${property.owner?.email ? `<a href="mailto:${escapeHtml(property.owner.email)}" style="color: #D5B577; text-decoration: none;">${escapeHtml(property.owner.email)}</a>` : "—"}</p>
        <p style="margin: 8px 0;"><strong>Phone:</strong> ${escapeHtml(property.owner?.phone || "—")}</p>
      </div>
      <p style="margin: 24px 0 0; color: #555; font-size: 15px; line-height: 1.6;">Please ensure you arrive on time and conduct a thorough ${inspectionLabel}. Submit your findings through the inspector dashboard.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
        const inspectorHtml = buildHostAEmailHtml({ titleSubtitle: `New ${inspectionLabelCap} Assignment`, bodyHtml: inspectorBodyHtml });
        await sendNotificationEmail({
          to: inspector.email,
          subject: isSecondInspection ? `New Second Inspection Assignment - ${propTitle}` : `New Inspection Assignment - ${propTitle}`,
          html: inspectorHtml,
        });
        console.log(`✅ Inspector assignment email sent to inspector: ${inspector.email}`);
      }
    } catch (emailError) {
      console.error("Error sending inspector assignment emails:", emailError);
      // Don't fail the request if email fails
    }

    res.status(200).json({
      message: "Inspector assigned successfully",
      property: {
        id: property._id,
        title: property.title,
        status: property.status,
        assignedInspector: property.assignedInspector,
        inspectionDate: property.inspectionDate,
        inspectionLocation: property.inspectionLocation
      }
    });
  } catch (error) {
    console.error("Error assigning inspector:", error);
    res.status(500).json({ 
      message: "Failed to assign inspector",
      error: error.message 
    });
  }
};

/**
 * REJECT PROPERTY
 * Admin can reject a property that is in "Pending" status
 */
export const rejectProperty = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({
        message: "Rejection reason is required"
      });
    }

    const property = await Property.findById(id).populate("owner", "fullName email");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (!["Pending", "Request_Submission"].includes(property.status)) {
      return res.status(400).json({
        message: `Cannot reject property. Current status is: ${property.status}. Property must be in Pending or Request Submission status.`
      });
    }

    property.status = "Rejected";
    property.inspectionNotes = reason;
    await property.save();

    // Send rejection notification email to property owner
    try {
      const { sendNotificationEmail, buildHostAEmailHtml, getDisplayTitle, escapeHtml } = await import("../../utils/email.js");
      const propTitle = getDisplayTitle(property);
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">We regret to inform you that your property <strong>${escapeHtml(propTitle)}</strong> has been <strong>rejected</strong>.</p>
      <p style="margin: 0 0 8px;"><strong>Reason for rejection:</strong></p>
      <p style="margin: 0 0 20px; background-color: #f5f5f5; padding: 15px; border-radius: 8px;">${escapeHtml(reason)}</p>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">If you believe this is an error or would like to appeal, please contact our support team.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Application Rejected", bodyHtml });
      await sendNotificationEmail({
        to: property.owner.email,
        subject: "Property Rejection - Hosta Global",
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
 * GET AVAILABLE INSPECTORS
 * Admin can view all available inspectors (Operations role)
 */
export const getAvailableInspectors = async (req, res) => {
  try {
    const operationsRole = await Role.findOne({ name: "Operations" });
    if (!operationsRole) {
      return res.status(404).json({ message: "Operations role not found" });
    }

    const inspectors = await User.find({
      role: operationsRole._id,
      isActive: true
    })
      .select("fullName email")
      .sort({ fullName: 1 })
      .lean();

    res.status(200).json({
      message: "Available inspectors retrieved successfully",
      count: inspectors.length,
      inspectors
    });
  } catch (error) {
    console.error("Error fetching inspectors:", error);
    res.status(500).json({ 
      message: "Failed to fetch inspectors",
      error: error.message 
    });
  }
};

/**
 * GET INSPECTOR ANALYTICS
 * Admin can view detailed analytics and performance metrics for a specific inspector
 */
export const getInspectorAnalytics = async (req, res) => {
  try {
    const { inspectorId } = req.params;

    // Find inspector
    const inspector = await User.findById(inspectorId)
      .populate("role", "name")
      .select("-password -emailVerificationToken")
      .lean();

    if (!inspector) {
      return res.status(404).json({ message: "Inspector not found" });
    }

    // Verify inspector has Operations role
    const operationsRole = await Role.findOne({ name: "Operations" });
    if (!operationsRole || inspector.role._id.toString() !== operationsRole._id.toString()) {
      return res.status(400).json({ message: "User is not an inspector" });
    }

    // Get all properties assigned to this inspector
    const assignedProperties = await Property.find({
      assignedInspector: inspectorId,
    })
      .populate("owner", "fullName email")
      .sort({ createdAt: -1 })
      .lean();

    // Calculate analytics
    const totalAssignments = assignedProperties.length;
    const activeInspections = assignedProperties.filter((p) => ["Inspection", "First_Inspection"].includes(p.status)).length;
    const completedInspections = assignedProperties.filter(
      (p) => ["Inspection_Offer", "Inspection_Completed"].includes(p.status)
    ).length;
    const rejectedInspections = assignedProperties.filter((p) => p.status === "Rejected").length;
    const completionRate =
      totalAssignments > 0 ? Math.round((completedInspections / totalAssignments) * 100) : 0;

    // Calculate average completion time (in days)
    let averageCompletionTime = 0;
    const completedWithDates = assignedProperties.filter(
      (p) => ["Inspection_Offer", "Inspection_Completed"].includes(p.status) && p.inspectionDate && p.inspectionFindings?.inspectedAt
    );
    if (completedWithDates.length > 0) {
      const totalDays = completedWithDates.reduce((sum, p) => {
        const assignedDate = new Date(p.inspectionDate);
        const completedDate = new Date(p.inspectionFindings.inspectedAt);
        const daysDiff = Math.ceil((completedDate - assignedDate) / (1000 * 60 * 60 * 24));
        return sum + daysDiff;
      }, 0);
      averageCompletionTime = Math.round(totalDays / completedWithDates.length);
    }

    // Group inspections by month (last 6 months)
    const inspectionsByMonth = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthName = monthDate.toLocaleDateString("en-US", { month: "short", year: "numeric" });
      const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
      const monthEnd = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0);

      const monthProperties = assignedProperties.filter((p) => {
        const propDate = new Date(p.createdAt || p.inspectionDate);
        return propDate >= monthStart && propDate <= monthEnd;
      });

      const monthCompleted = monthProperties.filter(
        (p) => ["Inspection_Offer", "Inspection_Completed"].includes(p.status)
      ).length;

      inspectionsByMonth.push({
        month: monthName,
        count: monthProperties.length,
        completed: monthCompleted,
      });
    }

    // Group inspections by status (includes both new and legacy statuses)
    const statusCounts = {
      Inspection: 0,
      First_Inspection: 0,
      Inspection_Completed: 0,
      Inspection_Offer: 0,
      Rejected: 0,
      Pending: 0,
      Request_Submission: 0,
    };

    assignedProperties.forEach((p) => {
      if (statusCounts.hasOwnProperty(p.status)) {
        statusCounts[p.status]++;
      }
    });

    const inspectionsByStatus = Object.entries(statusCounts)
      .filter(([_, count]) => count > 0)
      .map(([status, count]) => ({
        status: status.replace("_", " "),
        count,
      }));

    res.status(200).json({
      message: "Inspector analytics retrieved successfully",
      inspector,
      analytics: {
        totalAssignments,
        activeInspections,
        completedInspections,
        rejectedInspections,
        completionRate,
        averageCompletionTime,
        inspectionsByMonth,
        inspectionsByStatus,
      },
    });
  } catch (error) {
    console.error("Error fetching inspector analytics:", error);
    res.status(500).json({
      message: "Failed to fetch inspector analytics",
      error: error.message,
    });
  }
};

/**
 * GET CHECK-IN/CHECK-OUT AGENT ANALYTICS
 * Admin can view detailed analytics and performance metrics for a specific check-in/check-out agent
 */
export const getCheckInOutAgentAnalytics = async (req, res) => {
  try {
    const { agentId } = req.params;

    // Find agent
    const agent = await User.findById(agentId)
      .populate("role", "name")
      .select("-password -emailVerificationToken")
      .lean();

    if (!agent) {
      return res.status(404).json({ message: "Check-in/Check-out agent not found" });
    }

    // Verify agent has Check-In/Check-Out Agent role
    const checkInOutRole = await Role.findOne({ name: "Check-In/Check-Out Agent" });
    if (!checkInOutRole || agent.role._id.toString() !== checkInOutRole._id.toString()) {
      return res.status(400).json({ message: "User is not a check-in/check-out agent" });
    }

    // TODO: When booking system is implemented, fetch actual booking data
    // For now, we'll create a structure that can be populated with real data later
    // This allows the analytics page to work and show meaningful insights when data is available

    // Placeholder analytics structure - will be populated with actual booking data
    const analytics = {
      totalOperations: 0, // Total check-ins + check-outs
      totalCheckIns: 0,
      totalCheckOuts: 0,
      activeBookings: 0, // Currently active bookings being managed
      completedOperations: 0,
      averageOperationTime: 0, // Average time to complete check-in/check-out (minutes)
      operationsByMonth: [],
      operationsByType: [],
      peakHours: [], // Most active hours of the day
      operationsByDayOfWeek: [], // Distribution across days
      customerSatisfaction: 0, // If feedback system exists
      onTimeRate: 0, // Percentage of operations completed on time
    };

    // Generate last 6 months structure for operations
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthName = monthDate.toLocaleDateString("en-US", { month: "short", year: "numeric" });
      
      analytics.operationsByMonth.push({
        month: monthName,
        checkIns: 0,
        checkOuts: 0,
        total: 0,
      });
    }

    // Operations by type
    analytics.operationsByType = [
      { type: "Check-In", count: analytics.totalCheckIns },
      { type: "Check-Out", count: analytics.totalCheckOuts },
    ];

    // Peak hours (placeholder - will be calculated from actual data)
    const hours = Array.from({ length: 24 }, (_, i) => i);
    analytics.peakHours = hours.map((hour) => ({
      hour: `${hour.toString().padStart(2, "0")}:00`,
      count: 0,
    }));

    // Operations by day of week
    const daysOfWeek = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    analytics.operationsByDayOfWeek = daysOfWeek.map((day) => ({
      day,
      count: 0,
    }));

    res.status(200).json({
      message: "Check-in/Check-out agent analytics retrieved successfully",
      agent,
      analytics,
    });
  } catch (error) {
    console.error("Error fetching check-in/check-out agent analytics:", error);
    res.status(500).json({
      message: "Failed to fetch check-in/check-out agent analytics",
      error: error.message,
    });
  }
};

/**
 * GET AVAILABLE CHECK-IN/CHECK-OUT AGENTS
 * Get all available check-in/check-out agents for assignment
 */
export const getAvailableCheckInOutAgents = async (req, res) => {
  try {
    const checkInOutRole = await Role.findOne({ name: "Check-In/Check-Out Agent" });
    
    if (!checkInOutRole) {
      return res.status(404).json({ message: "Check-In/Check-Out Agent role not found" });
    }

    const agents = await User.find({
      role: checkInOutRole._id,
      isActive: true
    })
      .populate("role", "name")
      .select("-password -emailVerificationToken")
      .sort({ fullName: 1 })
      .lean();

    res.status(200).json({
      message: "Check-in/check-out agents retrieved successfully",
      agents: agents
    });
  } catch (error) {
    console.error("Error fetching check-in/check-out agents:", error);
    res.status(500).json({ 
      message: "Failed to fetch check-in/check-out agents",
      error: error.message 
    });
  }
};

/**
 * GET OPERATIONS TEAM MEMBERS
 * Admin can view all operations team members (inspectors and check-in/check-out agents)
 */
export const getOperationsTeam = async (req, res) => {
  try {
    // Get Operations role (inspectors)
    const operationsRole = await Role.findOne({ name: "Operations" });
    // Get Check-In/Check-Out Agent role
    const checkInOutRole = await Role.findOne({ name: "Check-In/Check-Out Agent" });

    if (!operationsRole && !checkInOutRole) {
      return res.status(404).json({ message: "Operations roles not found" });
    }

    // Fetch inspectors (Operations role)
    let inspectors = [];
    if (operationsRole) {
      inspectors = await User.find({
        role: operationsRole._id
      })
        .populate("role", "name")
        .select("-password -emailVerificationToken")
        .sort({ fullName: 1 })
        .lean();
    }

    // Fetch check-in/check-out agents
    let checkInOutAgents = [];
    if (checkInOutRole) {
      checkInOutAgents = await User.find({
        role: checkInOutRole._id
      })
        .populate("role", "name")
        .select("-password -emailVerificationToken")
        .sort({ fullName: 1 })
        .lean();
    }

    res.status(200).json({
      message: "Operations team retrieved successfully",
      inspectors: {
        count: inspectors.length,
        members: inspectors
      },
      checkInOutAgents: {
        count: checkInOutAgents.length,
        members: checkInOutAgents
      }
    });
  } catch (error) {
    console.error("Error fetching operations team:", error);
    res.status(500).json({ 
      message: "Failed to fetch operations team",
      error: error.message 
    });
  }
};

/**
 * GET INSPECTION RESULTS
 * Admin can view all properties with completed inspections
 */
export const getInspectionResults = async (req, res) => {
  try {
    const properties = await Property.find({
      status: { $in: ["Inspection_Offer", "Inspection_Completed"] }
    })
      .populate("owner", "fullName email")
      .populate("assignedInspector", "fullName email")
      .sort({ "inspectionFindings.inspectedAt": -1 })
      .lean();

    res.status(200).json({
      message: "Inspection results retrieved successfully",
      count: properties.length,
      properties
    });
  } catch (error) {
    console.error("Error fetching inspection results:", error);
    res.status(500).json({ 
      message: "Failed to fetch inspection results",
      error: error.message 
    });
  }
};

/**
 * GET ALL PROPERTY OWNERS (Admin view)
 * Admin can view all property owners (read-only, for dashboard statistics)
 */
export const getAllPropertyOwnersForAdmin = async (req, res) => {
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
