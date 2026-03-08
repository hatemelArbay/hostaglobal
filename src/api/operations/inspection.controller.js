// src/api/operations/inspection.controller.js
import Property from "../../models/Property.js";
import cloudinary from "../../config/cloudinary.js";

/**
 * Upload file buffer to Cloudinary
 */
const uploadToCloudinary = (fileBuffer, folder = "inspections") => {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Cloudinary upload timeout"));
    }, 60000);

    const stream = cloudinary.uploader.upload_stream(
      { resource_type: "auto", folder },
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
      reject(error);
    });
    
    try {
      stream.end(fileBuffer);
    } catch (error) {
      clearTimeout(timeout);
      reject(error);
    }
  });
};

/**
 * GET ASSIGNED INSPECTIONS
 * Inspector (Operations) can view all properties assigned to them
 */
export const getAssignedInspections = async (req, res) => {
  try {
    const inspector = req.user; // from authMiddleware
    const { status } = req.query;

    const filter = { assignedInspector: inspector.id };
    if (status) {
      filter.status = status;
    }

    const properties = await Property.find(filter)
      .populate("owner", "fullName email phone")
      .sort({ inspectionDate: 1 }) // Sort by inspection date (earliest first)
      .lean();

    res.status(200).json({
      message: "Assigned inspections retrieved successfully",
      count: properties.length,
      properties
    });
  } catch (error) {
    console.error("Error fetching assigned inspections:", error);
    res.status(500).json({ 
      message: "Failed to fetch assigned inspections",
      error: error.message 
    });
  }
};

/**
 * GET INSPECTION BY ID
 * Inspector can view details of a specific assigned inspection
 */
export const getInspectionById = async (req, res) => {
  try {
    const inspector = req.user;
    const { id } = req.params;

    const property = await Property.findById(id)
      .populate("owner", "fullName email phone")
      .lean();

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Verify this inspection is assigned to the current inspector
    if (property.assignedInspector?.toString() !== inspector.id.toString()) {
      return res.status(403).json({ 
        message: "This inspection is not assigned to you" 
      });
    }

    res.status(200).json({
      message: "Inspection details retrieved successfully",
      property
    });
  } catch (error) {
    console.error("Error fetching inspection:", error);
    res.status(500).json({ 
      message: "Failed to fetch inspection",
      error: error.message 
    });
  }
};

/**
 * SUBMIT INSPECTION RESULTS
 * Inspector submits inspection findings after visiting the property
 */
export const submitInspectionResults = async (req, res) => {
  try {
    const inspector = req.user;
    const { id } = req.params;
    const files = req.files;

    const {
      amenitiesVerified,
      missingAmenities,
      additionalNotes,
      criteriaVerified
    } = req.body;

    // Find property
    const property = await Property.findById(id);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Verify this inspection is assigned to the current inspector
    if (property.assignedInspector?.toString() !== inspector.id.toString()) {
      return res.status(403).json({ 
        message: "This inspection is not assigned to you" 
      });
    }

    if (!["Inspection", "First_Inspection", "Second_Inspection"].includes(property.status)) {
      return res.status(400).json({ 
        message: `Cannot submit results. Property status is: ${property.status}` 
      });
    }

    // Parse amenities (can be comma-separated or JSON array)
    let verifiedAmenities = [];
    if (amenitiesVerified) {
      if (typeof amenitiesVerified === 'string') {
        try {
          verifiedAmenities = JSON.parse(amenitiesVerified);
        } catch {
          verifiedAmenities = amenitiesVerified.includes(',') 
            ? amenitiesVerified.split(',').map(a => a.trim()).filter(a => a)
            : [amenitiesVerified.trim()];
        }
      } else if (Array.isArray(amenitiesVerified)) {
        verifiedAmenities = amenitiesVerified;
      }
    }

    let missingAmenitiesList = [];
    if (missingAmenities) {
      if (typeof missingAmenities === 'string') {
        try {
          missingAmenitiesList = JSON.parse(missingAmenities);
        } catch {
          missingAmenitiesList = missingAmenities.includes(',') 
            ? missingAmenities.split(',').map(a => a.trim()).filter(a => a)
            : [missingAmenities.trim()];
        }
      } else if (Array.isArray(missingAmenities)) {
        missingAmenitiesList = missingAmenities;
      }
    }

    // Validate that at least one amenity has been verified or marked as missing
    const hasAmenities = property.amenities && Array.isArray(property.amenities) && property.amenities.length > 0;
    const totalCheckedAmenities = (verifiedAmenities?.length || 0) + (missingAmenitiesList?.length || 0);
    
    if (hasAmenities && totalCheckedAmenities === 0) {
      return res.status(400).json({ 
        message: "Please verify at least one amenity (mark it as verified or missing) before submitting the inspection." 
      });
    }

    // Upload inspection photos if provided
    const inspectionPhotos = [];
    if (files?.photos && files.photos.length > 0) {
      console.log(`📸 Uploading ${files.photos.length} inspection photo(s)...`);
      for (const file of files.photos) {
        try {
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `inspections/${property._id}`
          );
          if (uploaded?.secure_url) {
            inspectionPhotos.push(uploaded.secure_url);
          }
        } catch (uploadError) {
          console.error(`Error uploading inspection photo:`, uploadError);
        }
      }
    }

    // Handle criteria verification
    if (criteriaVerified) {
      let verifiedCriteria = [];
      if (typeof criteriaVerified === 'string') {
        try {
          verifiedCriteria = JSON.parse(criteriaVerified);
        } catch {
          verifiedCriteria = [];
        }
      } else if (Array.isArray(criteriaVerified)) {
        verifiedCriteria = criteriaVerified;
      }

      // Update criteria verification status
      if (property.criteria && property.criteria.length > 0) {
        property.criteria = property.criteria.map((criterion) => {
          const criterionName = typeof criterion.name === 'object' ? criterion.name?.en : criterion.name;
          const verified = verifiedCriteria.find(
            (vc) => (vc.name || vc.name?.en) === criterionName || vc._id === criterion._id?.toString()
          );
          if (verified) {
            const obj = criterion.toObject ? criterion.toObject() : { ...criterion };
            return {
              ...obj,
              verified: verified.verified !== undefined ? verified.verified : true,
              verifiedAt: verified.verified !== false ? new Date() : undefined,
              notes: verified.notes || criterion.notes,
              quantity: criterion.quantifiable && verified.quantity != null
                ? Math.max(1, parseInt(verified.quantity, 10) || 1)
                : criterion.quantity
            };
          }
          return criterion;
        });
      }
    }

    // Update property with inspection findings
    property.inspectionFindings = {
      amenitiesVerified: verifiedAmenities,
      missingAmenities: missingAmenitiesList,
      additionalNotes: additionalNotes || "",
      inspectionPhotos: inspectionPhotos,
      inspectedAt: new Date()
    };
    // First inspection → Inspection_Completed only (no draft contract; Super Admin approves to Inspection_Offer later).
    // Second inspection → Second_Inspection_Completed (Super Admin approves to Photo_Shooting later).
    if (property.status === "Second_Inspection") {
      property.status = "Second_Inspection_Completed";
    } else {
      property.status = "Inspection_Completed";
    }
    await property.save();

    res.status(200).json({
      message: "Inspection results submitted successfully",
      property: {
        id: property._id,
        title: property.title,
        status: property.status,
        inspectionFindings: property.inspectionFindings
      }
    });
  } catch (error) {
    console.error("Error submitting inspection results:", error);
    res.status(500).json({ 
      message: "Failed to submit inspection results",
      error: error.message 
    });
  }
};

