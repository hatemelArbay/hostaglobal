// src/api/properties/property.controller.js
import mongoose from "mongoose";
import Property from "../../models/Property.js";
import Role from "../../models/Role.js";
import User from "../../models/User.js";
import { sendNotificationEmail, buildHostAEmailHtml, getDisplayTitle, getDisplayAddress, getDisplayCity, getDisplayCountry, escapeHtml } from "../../utils/email.js";
import cloudinary from "../../config/cloudinary.js";

/**
 * Upload buffer to Cloudinary with error handling and retry logic
 */
const uploadToCloudinary = async (fileBuffer, folder = "properties/temp", resourceType = "auto", retries = 2, fileInfo = {}) => {
  const uploadOptions = {
    resource_type: resourceType, // "auto" for images/videos, "raw" for PDFs and other documents
    folder: folder,
  };

  // For raw files (PDFs), preserve the format and ensure proper handling
  if (resourceType === "raw") {
    const originalname = fileInfo.originalname || "";
    
    // Preserve original filename WITH extension for raw files
    if (originalname) {
      uploadOptions.use_filename = true;
      uploadOptions.unique_filename = true;
      uploadOptions.overwrite = false;
      
      // For raw files, we MUST include the extension in the public_id
      // Cloudinary will preserve it in the URL only if it's in the public_id
      const fileNameWithoutPath = originalname.split('/').pop(); // Get just the filename
      // Keep the full filename including extension for raw files
      const baseName = fileNameWithoutPath.replace(/\.[^/.]+$/, ""); // Remove extension
      const extension = fileNameWithoutPath.split('.').pop()?.toLowerCase(); // Get extension
      
      // Set public_id with extension for raw files (especially PDFs)
      if (extension && (extension === 'pdf' || extension === 'doc' || extension === 'docx')) {
        // Include extension in public_id so Cloudinary preserves it in URL
        uploadOptions.public_id = `${baseName}.${extension}`;
      } else {
        uploadOptions.public_id = baseName;
      }
    }
    
    // Important: For raw files, ensure no image transformations are applied
    // Cloudinary will preserve the file format and extension from public_id
  }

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
 * Generate a short unique ID for a property
 */
const generateShortId = async () => {
  const characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excluding confusing characters like 0, O, I, 1
  const length = 6;
  let shortId;
  let isUnique = false;
  let attempts = 0;
  const maxAttempts = 10;

  while (!isUnique && attempts < maxAttempts) {
    // Generate random ID
    shortId = 'PROP-' + Array.from({ length }, () => 
      characters.charAt(Math.floor(Math.random() * characters.length))
    ).join('');

    // Check if ID already exists
    const existing = await Property.findOne({ shortId }).session(null);
    if (!existing) {
      isUnique = true;
    }
    attempts++;
  }

  if (!isUnique) {
    // Fallback: use timestamp-based ID if we can't generate a unique one
    shortId = 'PROP-' + Date.now().toString(36).toUpperCase().slice(-6);
  }

  return shortId;
};

/**
 * CREATE PROPERTY (Property Owner)
 */
export const createProperty = async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const owner = req.user; // from protectOwner middleware

    // Generate short unique ID
    const shortId = await generateShortId();

    // Parse form-data body (multer sends everything as strings)
    const {
      title,
      titleEn,
      titleAr,
      description,
      descriptionEn,
      descriptionAr,
      propertyType,
      rooms,
      bathrooms,
      size,
      floors,
      floorNumber,
      price,
      address,
      addressEn,
      addressAr,
      city,
      cityEn,
      cityAr,
      country,
      countryEn,
      countryAr,
      googleMapLink,
      landmark,
      landmarkAr,
      wifiName,
      wifiPassword,
      buildingAge,
      furnitureAge,
      apartmentsPerFloor,
      isInCompound,
      compoundName,
      compoundNameAr,
      compoundFacilities: compoundFacilitiesRaw,
      electricityMeterType,
      waterMeterType,
      propertyView,
      accessCode,
      featured,
      amenities: amenitiesRaw,
      criteria: criteriaRaw,
      balconies,
      balconyPhotoKeys,
      currentPropertyState,
      readyForInspector,
      currentRentalProcess,
      currentRentalRevenue,
      preferredInspectionTime
    } = req.body;

    // Parse multilingual fields - support both new format (en/ar) and old format (single string) for backward compatibility
    const parseMultilingual = (field, fieldEn, fieldAr) => {
      // If new format is provided (en/ar separately)
      if (fieldEn !== undefined || fieldAr !== undefined) {
        return {
          en: fieldEn || field || "",
          ar: fieldAr || field || ""
        };
      }
      // If field is a JSON string with en/ar
      if (field && typeof field === 'string') {
        try {
          const parsed = JSON.parse(field);
          if (parsed && (parsed.en || parsed.ar)) {
            return {
              en: parsed.en || "",
              ar: parsed.ar || ""
            };
          }
        } catch (e) {
          // Not JSON, treat as single value for both languages
        }
      }
      // Fallback: use single value for both languages (backward compatibility)
      return {
        en: field || "",
        ar: field || ""
      };
    };

    const titleMultilingual = parseMultilingual(title, titleEn, titleAr);
    const descriptionMultilingual = parseMultilingual(description, descriptionEn, descriptionAr);
    const addressMultilingual = parseMultilingual(address, addressEn, addressAr);
    const cityMultilingual = parseMultilingual(city, cityEn, cityAr);
    const countryMultilingual = parseMultilingual(country, countryEn, countryAr);
    const landmarkMultilingual = parseMultilingual(landmark, landmark, landmarkAr);
    const compoundNameMultilingual = parseMultilingual(compoundName, compoundName, compoundNameAr);

    // Handle amenities - can be array of strings or multilingual objects
    let amenities = [];
    if (amenitiesRaw) {
      if (typeof amenitiesRaw === 'string') {
        // Try to parse as JSON first
        try {
          amenities = JSON.parse(amenitiesRaw);
        } catch {
          // If not JSON, split by comma if it contains commas
          amenities = amenitiesRaw.includes(',') 
            ? amenitiesRaw.split(',').map(a => a.trim()).filter(a => a)
            : [amenitiesRaw.trim()];
        }
      } else if (Array.isArray(amenitiesRaw)) {
        amenities = amenitiesRaw;
      }
      
      // Convert to multilingual format if needed
      amenities = amenities.map(a => {
        if (typeof a === 'object' && (a.en || a.ar)) {
          // Already multilingual
          return { en: a.en || a.ar || "", ar: a.ar || a.en || "" };
        } else if (typeof a === 'string') {
          // Convert string to multilingual (use same value for both)
          return { en: a, ar: a };
        }
        return a;
      });
    }

    // Handle criteria - array of objects with multilingual name and category
    let criteria = [];
    if (criteriaRaw) {
      if (typeof criteriaRaw === 'string') {
        try {
          criteria = JSON.parse(criteriaRaw);
        } catch {
          // If not JSON, try to parse as array string
          criteria = [];
        }
      } else if (Array.isArray(criteriaRaw)) {
        criteria = criteriaRaw;
      }
      
      // Ensure criteria is an array of objects with multilingual name
      criteria = criteria
        .filter(c => c && (typeof c === 'string' || (typeof c === 'object' && (c.name || c.nameEn || c.nameAr))))
        .map(c => {
          if (typeof c === 'string') {
            return {
              name: { en: c, ar: c },
              category: { en: 'General', ar: 'عام' },
              verified: false
            };
          }
          
          // Check if name is already a multilingual object
          let nameMultilingual;
          if (c.name && typeof c.name === 'object' && (c.name.en || c.name.ar)) {
            // Already in multilingual format
            nameMultilingual = {
              en: c.name.en || c.name.ar || "",
              ar: c.name.ar || c.name.en || ""
            };
          } else {
            // Parse multilingual name from separate fields
            nameMultilingual = parseMultilingual(c.name, c.nameEn, c.nameAr);
          }
          
          // Check if category is already a multilingual object
          let categoryMultilingual;
          if (c.category && typeof c.category === 'object' && (c.category.en || c.category.ar)) {
            // Already in multilingual format
            categoryMultilingual = {
              en: c.category.en || c.category.ar || "General",
              ar: c.category.ar || c.category.en || "عام"
            };
          } else {
            // Parse multilingual category from separate fields
            categoryMultilingual = parseMultilingual(c.category, c.categoryEn, c.categoryAr);
            if (!categoryMultilingual.en && !categoryMultilingual.ar) {
              categoryMultilingual = { en: 'General', ar: 'عام' };
            }
          }
          
          return {
            name: nameMultilingual,
            category: categoryMultilingual,
            quantifiable: c.quantifiable === true,
            quantity: c.quantifiable && c.quantity != null ? Math.max(1, parseInt(c.quantity, 10) || 1) : undefined,
            verified: false
          };
        });
    }

    const files = req.files;

    console.log("📝 Property creation request - Files received:", {
      images: files?.images?.length || 0,
      videos: files?.videos?.length || 0,
      documents: files?.officialDocuments?.length || 0,
      buildingImages: files?.buildingImages?.length || 0,
      legalPapers: files?.legalPapers?.length || 0
    });

    // ===== Comprehensive Validation =====
    const validationErrors = [];

    // Required field validations
    if (!titleMultilingual.en || titleMultilingual.en.trim().length === 0) {
      validationErrors.push("Property title (English) is required");
    }
    if (!titleMultilingual.ar || titleMultilingual.ar.trim().length === 0) {
      validationErrors.push("Property title (Arabic) is required");
    }
    if (!addressMultilingual.en || addressMultilingual.en.trim().length === 0) {
      validationErrors.push("Property address (English) is required");
    }
    if (!addressMultilingual.ar || addressMultilingual.ar.trim().length === 0) {
      validationErrors.push("Property address (Arabic) is required");
    }

    if (!propertyType || propertyType.trim().length === 0) {
      validationErrors.push("Property type is required");
    }

    // Validate propertyType enum
    const validPropertyTypes = ["villa", "apartment", "vacation home", "studio", "townhome", "house"];
    if (propertyType && !validPropertyTypes.includes(propertyType.toLowerCase())) {
      validationErrors.push(`Invalid property type. Must be one of: ${validPropertyTypes.join(", ")}`);
    }

    // Validate apartment-specific field
    if (propertyType?.toLowerCase() === "apartment" && (!floorNumber || floorNumber.trim().length === 0)) {
      validationErrors.push("Floor number is required for apartments");
    }

    if (!rooms || isNaN(rooms) || parseInt(rooms) < 1) {
      validationErrors.push("Number of rooms is required and must be at least 1");
    }

    if (!bathrooms || isNaN(bathrooms) || parseInt(bathrooms) < 1) {
      validationErrors.push("Number of bathrooms is required and must be at least 1");
    }

    // Validate files
    if (!files?.images || files.images.length === 0) {
      validationErrors.push("At least one image is required");
    }
    if (!files?.videos || files.videos.length === 0) {
      validationErrors.push("Property video is required (at least one video)");
    }
    if (!files?.buildingImages || files.buildingImages.length === 0) {
      validationErrors.push("At least one building image is required");
    }

    // Always required fields
    if (!googleMapLink || String(googleMapLink).trim().length === 0) {
      validationErrors.push("Google Map Link is required");
    }
    if (!floors || isNaN(parseInt(floors, 10)) || parseInt(floors, 10) < 1) {
      validationErrors.push("Total floors is required and must be at least 1");
    }
    if (buildingAge === undefined || buildingAge === null || buildingAge === "") {
      validationErrors.push("Building age is required");
    } else if (isNaN(parseFloat(buildingAge)) || parseFloat(buildingAge) < 0) {
      validationErrors.push("Building age must be 0 or a valid number");
    }
    if (furnitureAge === undefined || furnitureAge === null || furnitureAge === "") {
      validationErrors.push("Furniture age is required");
    } else if (isNaN(parseFloat(furnitureAge)) || parseFloat(furnitureAge) < 0) {
      validationErrors.push("Furniture age must be 0 or a valid number");
    }
    if (!propertyView || String(propertyView).trim().length === 0) {
      validationErrors.push("Property view is required");
    }
    if (!currentPropertyState || String(currentPropertyState).trim().length === 0) {
      validationErrors.push("Current property state is required");
    }
    const readyVal = readyForInspector === true || readyForInspector === "true";
    const notReadyVal = readyForInspector === false || readyForInspector === "false";
    if (!readyVal && !notReadyVal) {
      validationErrors.push("Ready for Inspector must be explicitly set (Yes or No)");
    }
    if (!currentRentalProcess || String(currentRentalProcess).trim().length === 0) {
      validationErrors.push("Current rental process is required");
    }
    if (currentRentalRevenue === undefined || currentRentalRevenue === null || currentRentalRevenue === "") {
      validationErrors.push("Current rental revenue is required");
    } else if (isNaN(parseFloat(currentRentalRevenue)) || parseFloat(currentRentalRevenue) < 0) {
      validationErrors.push("Current rental revenue must be 0 or a valid number");
    }
    if (!electricityMeterType || String(electricityMeterType).trim().length === 0) {
      validationErrors.push("Electricity meter type is required");
    }
    if (!waterMeterType || String(waterMeterType).trim().length === 0) {
      validationErrors.push("Water meter type is required");
    }

    // Conditional: Preferred inspection time when ready for inspector
    if (readyVal && (!preferredInspectionTime || String(preferredInspectionTime).trim().length === 0)) {
      validationErrors.push("Preferred time for inspection is required when property is ready for inspector");
    }

    // Conditional: Compound name when inside compound
    const isInCompoundVal = isInCompound === true || isInCompound === "true";
    if (isInCompoundVal && (!compoundName || String(compoundName).trim().length === 0)) {
      validationErrors.push("Compound name is required when property is inside a compound");
    }

    // Minimum selection: amenities and criteria
    if (!amenities || amenities.length < 1) {
      validationErrors.push("Please select at least one amenity");
    }
    if (!criteria || criteria.length < 1) {
      validationErrors.push("Please select at least one criterion");
    }

    // Validate Cloudinary config before uploading
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      validationErrors.push("Server configuration error. Please contact support.");
    }

    // Return validation errors if any
    if (validationErrors.length > 0) {
      return res.status(400).json({
        message: "Validation failed",
        errors: validationErrors
      });
    }

    // ===== Upload Images =====
    const images = [];
    if (files?.images && files.images.length > 0) {
      console.log(`📸 Starting upload of ${files.images.length} image(s)...`);
      for (let i = 0; i < files.images.length; i++) {
        const file = files.images[i];
        try {
          console.log(`Uploading image ${i + 1}/${files.images.length}:`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Image buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/images`
          );
          
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          
          images.push(uploaded.secure_url);
          console.log(`✅ Image uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading image ${file.originalname}:`, uploadError);
          const errorMessage = uploadError.message?.includes('timeout') || uploadError.message?.includes('Timeout')
            ? `Image upload timeout. The file "${file.originalname}" may be too large. Please try again with a smaller image or check your internet connection.`
            : `Failed to upload image "${file.originalname}": ${uploadError.message || 'Unknown error'}`;
          throw new Error(errorMessage);
        }
      }
      console.log(`✅ All images uploaded successfully. Total: ${images.length}`);
    }

    // ===== Upload Videos =====
    const videos = [];
    if (files?.videos && files.videos.length > 0) {
      console.log(`🎥 Starting upload of ${files.videos.length} video(s)...`);
      for (let i = 0; i < files.videos.length; i++) {
        const file = files.videos[i];
        try {
          console.log(`Uploading video ${i + 1}/${files.videos.length}:`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Video buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/videos`
          );
          
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          
          videos.push(uploaded.secure_url);
          console.log(`✅ Video uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading video ${file.originalname}:`, uploadError);
          const errorMessage = uploadError.message?.includes('timeout') || uploadError.message?.includes('Timeout')
            ? `Video upload timeout. The file "${file.originalname}" may be too large. Please try again with a smaller video or check your internet connection.`
            : `Failed to upload video "${file.originalname}": ${uploadError.message || 'Unknown error'}`;
          throw new Error(errorMessage);
        }
      }
      console.log(`✅ All videos uploaded successfully. Total: ${videos.length}`);
    }

    // ===== Upload Official Documents =====
    const officialDocuments = [];
    if (files?.officialDocuments && files.officialDocuments.length > 0) {
      console.log(`📄 Starting upload of ${files.officialDocuments.length} document(s)...`);
      for (let i = 0; i < files.officialDocuments.length; i++) {
        const file = files.officialDocuments[i];
        try {
          console.log(`Uploading document ${i + 1}/${files.officialDocuments.length}:`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Document buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/documents`,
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
          console.log(`✅ Document uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading document ${file.originalname}:`, uploadError);
          throw new Error(`Failed to upload document ${file.originalname}: ${uploadError.message}`);
        }
      }
      console.log(`✅ All documents uploaded successfully. Total: ${officialDocuments.length}`);
    }

    // ===== Upload Building Images =====
    const buildingImages = [];
    if (files?.buildingImages && files.buildingImages.length > 0) {
      console.log(`🏢 Starting upload of ${files.buildingImages.length} building image(s)...`);
      for (let i = 0; i < files.buildingImages.length; i++) {
        const file = files.buildingImages[i];
        try {
          console.log(`Uploading building image ${i + 1}/${files.buildingImages.length}:`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Building image buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/building-images`
          );
          
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          
          buildingImages.push(uploaded.secure_url);
          console.log(`✅ Building image uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading building image ${file.originalname}:`, uploadError);
          const errorMessage = uploadError.message?.includes('timeout') || uploadError.message?.includes('Timeout')
            ? `Building image upload timeout. The file "${file.originalname}" may be too large. Please try again with a smaller image or check your internet connection.`
            : `Failed to upload building image "${file.originalname}": ${uploadError.message || 'Unknown error'}`;
          throw new Error(errorMessage);
        }
      }
      console.log(`✅ All building images uploaded successfully. Total: ${buildingImages.length}`);
    }

    // ===== Upload Legal Papers =====
    const legalPapers = [];
    if (files?.legalPapers && files.legalPapers.length > 0) {
      console.log(`📋 Starting upload of ${files.legalPapers.length} legal paper(s)...`);
      for (let i = 0; i < files.legalPapers.length; i++) {
        const file = files.legalPapers[i];
        try {
          console.log(`Uploading legal paper ${i + 1}/${files.legalPapers.length}:`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Legal paper buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/legal-papers`,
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
          
          legalPapers.push(pdfUrl);
          console.log(`✅ Legal paper uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading legal paper ${file.originalname}:`, uploadError);
          const errorMessage = uploadError.message?.includes('timeout') || uploadError.message?.includes('Timeout')
            ? `Legal paper upload timeout. The file "${file.originalname}" may be too large. Please try again with a smaller file or check your internet connection.`
            : `Failed to upload legal paper "${file.originalname}": ${uploadError.message || 'Unknown error'}`;
          throw new Error(errorMessage);
        }
      }
      console.log(`✅ All legal papers uploaded successfully. Total: ${legalPapers.length}`);
    }

    // ===== Upload Specific Legal Documents =====
    let propertyOwnerIdUrl = null;
    if (files?.propertyOwnerId && files.propertyOwnerId.length > 0) {
      const file = files.propertyOwnerId[0];
      try {
        console.log(`📋 Uploading Property Owner ID: ${file.originalname}, Size: ${file.size} bytes`);
        
        if (!file.buffer) {
          throw new Error("Property Owner ID buffer is missing");
        }
        
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${owner._id}/legal-documents/property-owner-id`,
          "raw",
          2,
          {
            originalname: file.originalname,
            mimetype: file.mimetype
          }
        );
        
        if (!uploaded || !uploaded.secure_url) {
          throw new Error("Cloudinary upload did not return a valid URL");
        }
        
        let pdfUrl = uploaded.secure_url;
        if (file.originalname.toLowerCase().endsWith('.pdf')) {
          const urlLower = pdfUrl.toLowerCase();
          if (!urlLower.includes('.pdf')) {
            const [baseUrl, queryParams] = pdfUrl.split('?');
            pdfUrl = baseUrl + '.pdf';
            if (queryParams) pdfUrl += '?' + queryParams;
          }
        }
        
        propertyOwnerIdUrl = pdfUrl;
        console.log(`✅ Property Owner ID uploaded successfully: ${pdfUrl}`);
      } catch (uploadError) {
        console.error(`❌ Error uploading Property Owner ID:`, uploadError);
        throw new Error(`Failed to upload Property Owner ID: ${uploadError.message || 'Unknown error'}`);
      }
    }

    let rentalOrOwnershipContractUrl = null;
    if (files?.rentalOrOwnershipContract && files.rentalOrOwnershipContract.length > 0) {
      const file = files.rentalOrOwnershipContract[0];
      try {
        console.log(`📋 Uploading Rental/Ownership Contract: ${file.originalname}, Size: ${file.size} bytes`);
        
        if (!file.buffer) {
          throw new Error("Contract buffer is missing");
        }
        
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${owner._id}/legal-documents/contract`,
          "raw",
          2,
          {
            originalname: file.originalname,
            mimetype: file.mimetype
          }
        );
        
        if (!uploaded || !uploaded.secure_url) {
          throw new Error("Cloudinary upload did not return a valid URL");
        }
        
        let pdfUrl = uploaded.secure_url;
        if (file.originalname.toLowerCase().endsWith('.pdf')) {
          const urlLower = pdfUrl.toLowerCase();
          if (!urlLower.includes('.pdf')) {
            const [baseUrl, queryParams] = pdfUrl.split('?');
            pdfUrl = baseUrl + '.pdf';
            if (queryParams) pdfUrl += '?' + queryParams;
          }
        }
        
        rentalOrOwnershipContractUrl = pdfUrl;
        console.log(`✅ Rental/Ownership Contract uploaded successfully: ${pdfUrl}`);
      } catch (uploadError) {
        console.error(`❌ Error uploading Contract:`, uploadError);
        throw new Error(`Failed to upload Rental/Ownership Contract: ${uploadError.message || 'Unknown error'}`);
      }
    }

    let powerOfAttorneyUrl = null;
    if (files?.powerOfAttorney && files.powerOfAttorney.length > 0) {
      const file = files.powerOfAttorney[0];
      try {
        console.log(`📋 Uploading Power of Attorney: ${file.originalname}, Size: ${file.size} bytes`);
        
        if (!file.buffer) {
          throw new Error("Power of Attorney buffer is missing");
        }
        
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${owner._id}/legal-documents/power-of-attorney`,
          "raw",
          2,
          {
            originalname: file.originalname,
            mimetype: file.mimetype
          }
        );
        
        if (!uploaded || !uploaded.secure_url) {
          throw new Error("Cloudinary upload did not return a valid URL");
        }
        
        let pdfUrl = uploaded.secure_url;
        if (file.originalname.toLowerCase().endsWith('.pdf')) {
          const urlLower = pdfUrl.toLowerCase();
          if (!urlLower.includes('.pdf')) {
            const [baseUrl, queryParams] = pdfUrl.split('?');
            pdfUrl = baseUrl + '.pdf';
            if (queryParams) pdfUrl += '?' + queryParams;
          }
        }
        
        powerOfAttorneyUrl = pdfUrl;
        console.log(`✅ Power of Attorney uploaded successfully: ${pdfUrl}`);
      } catch (uploadError) {
        console.error(`❌ Error uploading Power of Attorney:`, uploadError);
        throw new Error(`Failed to upload Power of Attorney: ${uploadError.message || 'Unknown error'}`);
      }
    }

    // ===== Upload Living Room Photo =====
    let livingRoomPhotoUrl = null;
    if (files?.livingRoomPhoto && files.livingRoomPhoto.length > 0) {
      const file = files.livingRoomPhoto[0];
      try {
        console.log(`📸 Uploading living room photo: ${file.originalname}, Size: ${file.size} bytes`);
        
        if (!file.buffer) {
          throw new Error("Living room photo buffer is missing");
        }
        
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `properties/${owner._id}/living-room`
        );
        
        if (!uploaded || !uploaded.secure_url) {
          throw new Error("Cloudinary upload did not return a valid URL");
        }
        
        livingRoomPhotoUrl = uploaded.secure_url;
        console.log(`✅ Living room photo uploaded successfully: ${uploaded.secure_url}`);
      } catch (uploadError) {
        console.error(`❌ Error uploading living room photo ${file.originalname}:`, uploadError);
        throw new Error(`Failed to upload living room photo: ${uploadError.message || 'Unknown error'}`);
      }
    }

    // ===== Upload Room Photos =====
    const roomPhotosArray = [];
    if (files?.roomPhotos && files.roomPhotos.length > 0) {
      console.log(`🛏️ Starting upload of ${files.roomPhotos.length} room photo(s)...`);
      let roomPhotoKeys = [];
      if (req.body.roomPhotoKeys) {
        try {
          // Try to parse as JSON first (if sent as JSON string)
          roomPhotoKeys = typeof req.body.roomPhotoKeys === 'string' 
            ? JSON.parse(req.body.roomPhotoKeys) 
            : (Array.isArray(req.body.roomPhotoKeys) ? req.body.roomPhotoKeys : [req.body.roomPhotoKeys]);
        } catch {
          // If parsing fails, treat as single value or array
          roomPhotoKeys = Array.isArray(req.body.roomPhotoKeys) ? req.body.roomPhotoKeys : [req.body.roomPhotoKeys];
        }
      }
      
      for (let i = 0; i < files.roomPhotos.length; i++) {
        const file = files.roomPhotos[i];
        const roomKey = roomPhotoKeys[i] || `room${i + 1}`;
        // Extract room number from key (e.g., "room1" -> 1, "room2" -> 2)
        const roomNumber = parseInt(roomKey.replace(/\D/g, '')) || (i + 1);
        
        try {
          console.log(`Uploading room photo ${i + 1}/${files.roomPhotos.length} (Room ${roomNumber}):`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Room photo buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/rooms/room-${roomNumber}`
          );
          
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          
          roomPhotosArray.push({
            roomNumber: roomNumber,
            photoUrl: uploaded.secure_url
          });
          console.log(`✅ Room ${roomNumber} photo uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading room photo ${file.originalname}:`, uploadError);
          throw new Error(`Failed to upload room photo "${file.originalname}": ${uploadError.message || 'Unknown error'}`);
        }
      }
      console.log(`✅ All room photos uploaded successfully. Total: ${roomPhotosArray.length}`);
    }

    // ===== Upload Bathroom Photos =====
    const bathroomPhotosArray = [];
    if (files?.bathroomPhotos && files.bathroomPhotos.length > 0) {
      console.log(`🚿 Starting upload of ${files.bathroomPhotos.length} bathroom photo(s)...`);
      let bathroomPhotoKeys = [];
      if (req.body.bathroomPhotoKeys) {
        try {
          // Try to parse as JSON first (if sent as JSON string)
          bathroomPhotoKeys = typeof req.body.bathroomPhotoKeys === 'string' 
            ? JSON.parse(req.body.bathroomPhotoKeys) 
            : (Array.isArray(req.body.bathroomPhotoKeys) ? req.body.bathroomPhotoKeys : [req.body.bathroomPhotoKeys]);
        } catch {
          // If parsing fails, treat as single value or array
          bathroomPhotoKeys = Array.isArray(req.body.bathroomPhotoKeys) ? req.body.bathroomPhotoKeys : [req.body.bathroomPhotoKeys];
        }
      }
      
      for (let i = 0; i < files.bathroomPhotos.length; i++) {
        const file = files.bathroomPhotos[i];
        const bathroomKey = bathroomPhotoKeys[i] || `bathroom${i + 1}`;
        // Extract bathroom number from key (e.g., "bathroom1" -> 1, "bathroom2" -> 2)
        const bathroomNumber = parseInt(bathroomKey.replace(/\D/g, '')) || (i + 1);
        
        try {
          console.log(`Uploading bathroom photo ${i + 1}/${files.bathroomPhotos.length} (Bathroom ${bathroomNumber}):`, file.originalname, `Size: ${file.size} bytes`);
          
          if (!file.buffer) {
            throw new Error("Bathroom photo buffer is missing");
          }
          
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/bathrooms/bathroom-${bathroomNumber}`
          );
          
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          
          bathroomPhotosArray.push({
            bathroomNumber: bathroomNumber,
            photoUrl: uploaded.secure_url
          });
          console.log(`✅ Bathroom ${bathroomNumber} photo uploaded successfully: ${uploaded.secure_url}`);
        } catch (uploadError) {
          console.error(`❌ Error uploading bathroom photo ${file.originalname}:`, uploadError);
          throw new Error(`Failed to upload bathroom photo "${file.originalname}": ${uploadError.message || 'Unknown error'}`);
        }
      }
      console.log(`✅ All bathroom photos uploaded successfully. Total: ${bathroomPhotosArray.length}`);
    }

    // ===== Upload Balcony Photos =====
    const balconyPhotosArray = [];
    if (files?.balconyPhotos && files.balconyPhotos.length > 0) {
      console.log(`🪴 Starting upload of ${files.balconyPhotos.length} balcony photo(s)...`);
      let parsedBalconyPhotoKeys = [];
      if (balconyPhotoKeys) {
        try {
          parsedBalconyPhotoKeys = typeof balconyPhotoKeys === 'string'
            ? JSON.parse(balconyPhotoKeys)
            : (Array.isArray(balconyPhotoKeys) ? balconyPhotoKeys : [balconyPhotoKeys]);
        } catch {
          parsedBalconyPhotoKeys = Array.isArray(balconyPhotoKeys) ? balconyPhotoKeys : [balconyPhotoKeys];
        }
      }
      for (let i = 0; i < files.balconyPhotos.length; i++) {
        const file = files.balconyPhotos[i];
        const balconyKey = parsedBalconyPhotoKeys[i] || `balcony${i + 1}`;
        const balconyNumber = parseInt(balconyKey.replace(/\D/g, '')) || (i + 1);
        try {
          console.log(`Uploading balcony photo ${i + 1}/${files.balconyPhotos.length} (Balcony ${balconyNumber}):`, file.originalname);
          if (!file.buffer) {
            throw new Error("Balcony photo buffer is missing");
          }
          const uploaded = await uploadToCloudinary(
            file.buffer,
            `properties/${owner._id}/balconies/balcony-${balconyNumber}`
          );
          if (!uploaded || !uploaded.secure_url) {
            throw new Error("Cloudinary upload did not return a valid URL");
          }
          balconyPhotosArray.push({
            balconyNumber,
            photoUrl: uploaded.secure_url
          });
          console.log(`✅ Balcony ${balconyNumber} photo uploaded successfully`);
        } catch (uploadError) {
          console.error(`❌ Error uploading balcony photo ${file.originalname}:`, uploadError);
          throw new Error(`Failed to upload balcony photo "${file.originalname}": ${uploadError.message || 'Unknown error'}`);
        }
      }
      console.log(`✅ All balcony photos uploaded successfully. Total: ${balconyPhotosArray.length}`);
    }

    // Handle compound facilities - can be array of strings or multilingual objects
    let compoundFacilities = [];
    if (compoundFacilitiesRaw) {
      if (typeof compoundFacilitiesRaw === 'string') {
        try {
          compoundFacilities = JSON.parse(compoundFacilitiesRaw);
        } catch {
          compoundFacilities = compoundFacilitiesRaw.includes(',') 
            ? compoundFacilitiesRaw.split(',').map(f => f.trim()).filter(f => f)
            : [compoundFacilitiesRaw.trim()];
        }
      } else if (Array.isArray(compoundFacilitiesRaw)) {
        compoundFacilities = compoundFacilitiesRaw;
      }
      
      // Convert to multilingual format if needed
      compoundFacilities = compoundFacilities.map(f => {
        if (typeof f === 'object' && (f.en || f.ar)) {
          // Already multilingual
          return { en: f.en || f.ar || "", ar: f.ar || f.en || "" };
        } else if (typeof f === 'string') {
          // Convert string to multilingual (use same value for both)
          return { en: f, ar: f };
        }
        return f;
      });
    }

    // Log what will be saved to database
    console.log("💾 Preparing to save property with:", {
      imagesCount: images.length,
      videosCount: videos.length,
      officialDocumentsCount: officialDocuments.length,
      legalPapersCount: legalPapers.length,
      buildingImagesCount: buildingImages.length,
      livingRoomPhoto: livingRoomPhotoUrl ? "Yes" : "No",
      roomPhotosCount: roomPhotosArray.length,
      bathroomPhotosCount: bathroomPhotosArray.length,
      balconyPhotosCount: balconyPhotosArray.length,
      propertyOwnerId: propertyOwnerIdUrl ? "Yes" : "No",
      rentalOrOwnershipContract: rentalOrOwnershipContractUrl ? "Yes" : "No",
      powerOfAttorney: powerOfAttorneyUrl ? "Yes" : "No",
    });

    // ===== Create Property =====
    const propertyData = {
      shortId, // Add short unique ID
      title: titleMultilingual,
      description: descriptionMultilingual,
      owner: owner._id,

      propertyType: propertyType.toLowerCase(),
      rooms: parseInt(rooms) || 0,
      bathrooms: parseInt(bathrooms) || 0,
      balconies: balconies != null && balconies !== '' ? parseInt(balconies) || 0 : 0,
      size: size ? parseFloat(size) : undefined,
      floors: floors ? parseInt(floors) : undefined,
      floorNumber: floorNumber ? parseInt(floorNumber) : undefined,
      price: price ? parseFloat(price) : undefined,

      address: addressMultilingual,
      city: cityMultilingual,
      country: countryMultilingual,
      googleMapLink,
      landmark: landmarkMultilingual.en || landmarkMultilingual.ar ? landmarkMultilingual : undefined,

      // WiFi Information
      wifiName: wifiName ? String(wifiName).trim() : undefined,
      wifiPassword: wifiPassword ? String(wifiPassword).trim() : undefined,

      // Building & Furniture Age
      buildingAge: buildingAge ? parseInt(buildingAge) : undefined,
      furnitureAge: furnitureAge ? parseInt(furnitureAge) : undefined,

      // Apartment/Building Details
      apartmentsPerFloor: apartmentsPerFloor ? parseInt(apartmentsPerFloor) : undefined,
      isInCompound: isInCompound === "true" || isInCompound === true,
      compoundName: compoundNameMultilingual.en || compoundNameMultilingual.ar ? compoundNameMultilingual : undefined,
      compoundFacilities: compoundFacilities.length > 0 ? compoundFacilities : undefined,
      buildingImages: buildingImages.length > 0 ? buildingImages : undefined,

      // Electricity Meter
      electricityMeterType: electricityMeterType || undefined,

      // Water Meter
      waterMeterType: waterMeterType || undefined,

      // Property View
      propertyView: propertyView || undefined,

      // Access Code
      accessCode: accessCode ? String(accessCode).trim() : undefined,

      amenities,
      criteria,

      // Images and videos - always save as arrays (even if empty)
      images: images.length > 0 ? images : [],
      videos: videos.length > 0 ? videos : [],
      
      // Room-specific photos
      livingRoomPhoto: livingRoomPhotoUrl || undefined,
      roomPhotos: roomPhotosArray.length > 0 ? roomPhotosArray : undefined,
      bathroomPhotos: bathroomPhotosArray.length > 0 ? bathroomPhotosArray : undefined,
      balconyPhotos: balconyPhotosArray.length > 0 ? balconyPhotosArray : undefined,

      // Property Status & Inspection Preferences
      currentPropertyState: currentPropertyState && ["Rented", "Vacant", "Available"].includes(currentPropertyState) ? currentPropertyState : "Available",
      readyForInspector: readyForInspector === "true" || readyForInspector === true,
      currentRentalProcess: currentRentalProcess && ["Daily", "Monthly"].includes(currentRentalProcess) ? currentRentalProcess : undefined,
      currentRentalRevenue: currentRentalRevenue != null && currentRentalRevenue !== '' ? parseFloat(currentRentalRevenue) || undefined : undefined,
      preferredInspectionTime: preferredInspectionTime ? String(preferredInspectionTime).trim() : undefined,

      // Official documents - always save as array (even if empty)
      officialDocuments: officialDocuments.length > 0 ? officialDocuments : [],
      
      // Legal papers - always save as array (even if empty)
      legalPapers: legalPapers.length > 0 ? legalPapers : [],
      
      // Specific legal documents
      propertyOwnerId: propertyOwnerIdUrl || undefined,
      rentalOrOwnershipContract: rentalOrOwnershipContractUrl || undefined,
      powerOfAttorney: powerOfAttorneyUrl || undefined,

      featured: featured === "true" || featured === true,

      status: "Request_Submission"
    };

    console.log("💾 Property data arrays:", {
      images: images,
      videos: videos,
      officialDocuments: officialDocuments,
      legalPapers: legalPapers,
      buildingImages: buildingImages,
    });

    const [property] = await Property.create([propertyData], { session });

    await session.commitTransaction();
    session.endSession();

    console.log("✅ Property created successfully:", {
      propertyId: property._id,
      shortId: property.shortId,
      imagesSaved: property.images?.length || 0,
      videosSaved: property.videos?.length || 0,
      officialDocumentsSaved: property.officialDocuments?.length || 0,
      legalPapersSaved: property.legalPapers?.length || 0,
      buildingImagesSaved: property.buildingImages?.length || 0,
      livingRoomPhoto: property.livingRoomPhoto ? "Yes" : "No",
      roomPhotosSaved: property.roomPhotos?.length || 0,
      bathroomPhotosSaved: property.bathroomPhotos?.length || 0,
      propertyOwnerId: property.propertyOwnerId ? "Yes" : "No",
      rentalOrOwnershipContract: property.rentalOrOwnershipContract ? "Yes" : "No",
      powerOfAttorney: property.powerOfAttorney ? "Yes" : "No",
    });

    console.log("✅ Property created successfully:", {
      propertyId: property._id,
      shortId: property.shortId,
      imagesSaved: property.images?.length || 0,
      videosSaved: property.videos?.length || 0,
      officialDocumentsSaved: property.officialDocuments?.length || 0,
      legalPapersSaved: property.legalPapers?.length || 0,
      buildingImagesSaved: property.buildingImages?.length || 0,
      livingRoomPhoto: property.livingRoomPhoto ? "Yes" : "No",
      roomPhotosSaved: property.roomPhotos?.length || 0,
      bathroomPhotosSaved: property.bathroomPhotos?.length || 0,
      propertyOwnerId: property.propertyOwnerId ? "Yes" : "No",
      rentalOrOwnershipContract: property.rentalOrOwnershipContract ? "Yes" : "No",
      powerOfAttorney: property.powerOfAttorney ? "Yes" : "No",
    });

    // Populate owner details for email
    await property.populate("owner", "fullName email");

    // Verify what was actually saved to the database
    const savedProperty = await Property.findById(property._id).lean();
    console.log("🔍 Verification - Property saved to database:", {
      propertyId: savedProperty._id,
      imagesInDB: savedProperty.images?.length || 0,
      videosInDB: savedProperty.videos?.length || 0,
      officialDocumentsInDB: savedProperty.officialDocuments?.length || 0,
      legalPapersInDB: savedProperty.legalPapers?.length || 0,
      buildingImagesInDB: savedProperty.buildingImages?.length || 0,
      livingRoomPhotoInDB: savedProperty.livingRoomPhoto ? "Yes" : "No",
      roomPhotosInDB: savedProperty.roomPhotos?.length || 0,
      bathroomPhotosInDB: savedProperty.bathroomPhotos?.length || 0,
      propertyOwnerIdInDB: savedProperty.propertyOwnerId ? "Yes" : "No",
      rentalOrOwnershipContractInDB: savedProperty.rentalOrOwnershipContract ? "Yes" : "No",
      powerOfAttorneyInDB: savedProperty.powerOfAttorney ? "Yes" : "No",
    });

    // Send email to property owner
    try {
      const propTitle = getDisplayTitle(property);
      const locationStr = [getDisplayAddress(property), getDisplayCity(property), getDisplayCountry(property)].filter(Boolean).join(", ") || "—";
      const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Thank you for submitting your property listing on Hosta Global!</p>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Title:</strong> ${escapeHtml(propTitle)}</p>
        <p style="margin: 8px 0;"><strong>Type:</strong> ${escapeHtml(property.propertyType ? property.propertyType.charAt(0).toUpperCase() + property.propertyType.slice(1) : "—")}</p>
        <p style="margin: 8px 0;"><strong>Location:</strong> ${escapeHtml(locationStr)}</p>
        <p style="margin: 8px 0;"><strong>Status:</strong> <span style="color: #d4a017; font-weight: bold;">Pending Approval</span></p>
      </div>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Your property has been successfully submitted and is now awaiting review by our team. We will notify you once your property has been approved and is live on our platform.</p>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px;">If you have any questions, contact us at <a href="mailto:support@hostaglobal.com" style="color: #D5B577; text-decoration: none;">support@hostaglobal.com</a> or call <strong>0120 425 2252</strong>.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>Hosta Global Team</strong></p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "Property Submission Received", bodyHtml });
      await sendNotificationEmail({
        to: owner.email,
        subject: "Property Submission Received - Hosta Global",
        html,
      });
      console.log(`✅ Property submission confirmation email sent to ${owner.email}`);
    } catch (emailError) {
      console.error("Error sending property owner confirmation email:", emailError);
      // Don't fail the request if email fails
    }

    // Send email to Super Admin
    const superAdminEmail = process.env.SUPER_ADMIN_EMAIL || "hatemel3arby@gmail.com";
    if (!superAdminEmail) {
      console.warn("⚠️ SUPER_ADMIN_EMAIL not set in environment variables");
    }
    try {
      const propTitle = getDisplayTitle(property);
      const locationStr = [getDisplayAddress(property), getDisplayCity(property), getDisplayCountry(property)].filter(Boolean).join(", ") || "—";
      const bodyHtml = `
      <p style="margin: 0 0 20px; color: #333; font-size: 16px; line-height: 1.5;">A new property has been submitted and is awaiting your approval.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e8e8e8; border-radius: 8px; background-color: #fafafa; margin: 20px 0;">
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Property ID</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B; font-weight: 600;">${escapeHtml(String(property._id))}</td></tr>
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Title</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(propTitle)}</td></tr>
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Type</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(property.propertyType ? property.propertyType.charAt(0).toUpperCase() + property.propertyType.slice(1) : "—")}</td></tr>
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Rooms</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(String(property.rooms ?? "—"))}</td></tr>
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Bathrooms</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(String(property.bathrooms ?? "—"))}</td></tr>
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Location</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(locationStr)}</td></tr>
        <tr><td style="padding: 14px 18px; color: #666; font-size: 12px; text-transform: uppercase;">Status</td><td style="padding: 14px 18px; color: #d4a017; font-weight: bold;">Pending</td></tr>
      </table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e8e8e8; border-radius: 8px; background-color: #fafafa; margin: 20px 0;">
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Owner Name</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(owner.fullName || "—")}</td></tr>
        <tr><td style="padding: 14px 18px; color: #666; font-size: 12px; text-transform: uppercase;">Owner Email</td><td style="padding: 14px 18px;"><a href="mailto:${escapeHtml(owner.email)}" style="color: #D5B577; text-decoration: none;">${escapeHtml(owner.email)}</a></td></tr>
      </table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e8e8e8; border-radius: 8px; background-color: #fafafa; margin: 20px 0;">
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Images</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${images.length} file(s)</td></tr>
        <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase;">Videos</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${videos.length} file(s)</td></tr>
        <tr><td style="padding: 14px 18px; color: #666; font-size: 12px; text-transform: uppercase;">Documents</td><td style="padding: 14px 18px; color: #1D2A3B;">${officialDocuments.length} file(s)</td></tr>
      </table>
      <p style="margin: 24px 0 0; color: #555; font-size: 15px;">Please review this property submission in the Super Admin dashboard and take appropriate action.</p>
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Hosta Global — automated notification</p>
    `;
      const html = buildHostAEmailHtml({ titleSubtitle: "New Property Submission", bodyHtml });
      await sendNotificationEmail({
        to: superAdminEmail,
        subject: `New Property Submission - ${propTitle}`,
        html,
      });
      console.log(`✅ New property notification email sent to ${superAdminEmail}`);
    } catch (emailError) {
      console.error("Error sending super admin notification email:", emailError);
      // Don't fail the request if email fails
    }

    res.status(201).json({
      message: "Property submitted successfully and pending approval",
      property
    });
  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    console.error("Property creation error:", error);

    // Determine appropriate status code
    const statusCode = error.message?.includes('Validation') || error.message?.includes('Required') ? 400 : 500;
    
    res.status(statusCode).json({
      message: "Failed to create property. Please check your input and try again.",
      error: error.message || "An unexpected error occurred",
      details: error.errors || undefined
    });
  }
};

/**
 * GET PROPERTY BY ID
 */
export const getPropertyById = async (req, res) => {
  try {
    const property = await Property.findById(req.params.id)
      .populate("owner", "fullName email phone")
      .populate("packages", "name description price selectedDates packageType discountPercentage isActive")
      .lean();

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    // Only show Active properties to public (match list/featured filter)
    if (!req.user || (req.user.role !== "Super_Admin" && req.user.role !== "Admin")) {
      if (property.status !== "Active") {
        return res.status(404).json({ message: "Property not found" });
      }
    }

    res.status(200).json({ property });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to fetch property" });
  }
};

/**
 * GET ALL PROPERTIES (with filters)
 * Public endpoint - can filter by status, featured, propertyType, city, etc.
 */
export const getAllProperties = async (req, res) => {
  try {
    const {
      status,
      featured,
      propertyType,
      city,
      country,
      minPrice,
      maxPrice,
      minRooms,
      maxRooms,
      page = 1,
      limit = 10,
      sortBy = "createdAt",
      sortOrder = "desc"
    } = req.query;

    // Build filter object
    const filter = {};

    // Only show Active properties to public (unless admin/super admin)
    if (!req.user || (req.user.role !== "Super_Admin" && req.user.role !== "Admin")) {
      filter.status = "Active";
    } else if (status) {
      filter.status = status;
    }

    if (featured !== undefined) {
      filter.featured = featured === "true" || featured === true;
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

    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = parseFloat(minPrice);
      if (maxPrice) filter.price.$lte = parseFloat(maxPrice);
    }

    if (minRooms || maxRooms) {
      filter.rooms = {};
      if (minRooms) filter.rooms.$gte = parseInt(minRooms);
      if (maxRooms) filter.rooms.$lte = parseInt(maxRooms);
    }

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Sort
    const sort = {};
    sort[sortBy] = sortOrder === "asc" ? 1 : -1;

    // Execute query
    const [properties, total] = await Promise.all([
      Property.find(filter)
        .populate("owner", "fullName email")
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
 * GET FEATURED PROPERTIES
 * Public endpoint - returns only featured and Active properties
 */
export const getFeaturedProperties = async (req, res) => {
  try {
    const { limit = 10 } = req.query;

    const properties = await Property.find({
      featured: true,
      status: "Active"
    })
      .populate("owner", "fullName email")
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .lean();

    res.status(200).json({
      message: "Featured properties retrieved successfully",
      count: properties.length,
      properties
    });
  } catch (error) {
    console.error("Error fetching featured properties:", error);
    res.status(500).json({ 
      message: "Failed to fetch featured properties",
      error: error.message 
    });
  }
};

/**
 * GET PROPERTIES BY OWNER
 * Property Owner can view all their own properties
 */
export const getPropertiesByOwner = async (req, res) => {
  try {
    const owner = req.user;
    const { status } = req.query;

    const filter = { owner: owner._id };
    if (status) {
      filter.status = status;
    }

    const properties = await Property.find(filter)
      .populate("owner", "fullName email")
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      message: "Properties retrieved successfully",
      count: properties.length,
      properties
    });
  } catch (error) {
    console.error("Error fetching owner properties:", error);
    res.status(500).json({ 
      message: "Failed to fetch properties",
      error: error.message 
    });
  }
};

/**
 * UPDATE PROPERTY
 * Super Admin only - can update any property
 */
export const updateProperty = async (req, res) => {
  try {
    const { id } = req.params;
    const files = req.files;

    const property = await Property.findById(id);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    const {
      title,
      titleEn,
      titleAr,
      description,
      descriptionEn,
      descriptionAr,
      propertyType,
      rooms,
      bathrooms,
      size,
      floors,
      floorNumber,
      price,
      address,
      addressEn,
      addressAr,
      city,
      cityEn,
      cityAr,
      country,
      countryEn,
      countryAr,
      googleMapLink,
      featured,
      amenities: amenitiesRaw
    } = req.body;

    // Parse multilingual fields helper function
    const parseMultilingual = (field, fieldEn, fieldAr) => {
      if (fieldEn !== undefined || fieldAr !== undefined) {
        return {
          en: fieldEn || field || "",
          ar: fieldAr || field || ""
        };
      }
      if (field && typeof field === 'string') {
        try {
          const parsed = JSON.parse(field);
          if (parsed && (parsed.en || parsed.ar)) {
            return {
              en: parsed.en || "",
              ar: parsed.ar || ""
            };
          }
        } catch (e) {
          // Not JSON
        }
      }
      // If field is already an object with en/ar, return it
      if (field && typeof field === 'object' && (field.en || field.ar)) {
        return field;
      }
      return null; // Don't update if not provided
    };

    let amenities = property.amenities || [];
    if (amenitiesRaw !== undefined) {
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
    }

    const titleMultilingual = parseMultilingual(title, titleEn, titleAr);
    if (titleMultilingual) property.title = titleMultilingual;
    
    const descriptionMultilingual = parseMultilingual(description, descriptionEn, descriptionAr);
    if (descriptionMultilingual) property.description = descriptionMultilingual;
    
    if (propertyType) property.propertyType = propertyType.toLowerCase();
    if (rooms) property.rooms = parseInt(rooms);
    if (bathrooms) property.bathrooms = parseInt(bathrooms);
    if (size) property.size = parseFloat(size);
    if (floors) property.floors = parseInt(floors);
    if (floorNumber) property.floorNumber = parseInt(floorNumber);
    if (price) property.price = parseFloat(price);
    
    const addressMultilingual = parseMultilingual(address, addressEn, addressAr);
    if (addressMultilingual) property.address = addressMultilingual;
    
    const cityMultilingual = parseMultilingual(city, cityEn, cityAr);
    if (cityMultilingual) property.city = cityMultilingual;
    
    const countryMultilingual = parseMultilingual(country, countryEn, countryAr);
    if (countryMultilingual) property.country = countryMultilingual;
    if (googleMapLink) property.googleMapLink = googleMapLink;
    if (featured !== undefined) property.featured = featured === "true" || featured === true;
    property.amenities = amenities;

    // Get owner ID for folder structure (use property owner, not the user updating)
    const ownerId = property.owner.toString();

    if (files?.images && files.images.length > 0) {
      const newImages = [];
      for (const file of files.images) {
        try {
          const uploaded = await uploadToCloudinary(file.buffer, `properties/${ownerId}/images`);
          if (uploaded?.secure_url) newImages.push(uploaded.secure_url);
        } catch (uploadError) {
          console.error(`Error uploading image:`, uploadError);
        }
      }
      property.images = [...(property.images || []), ...newImages];
    }

    if (files?.videos && files.videos.length > 0) {
      const newVideos = [];
      for (const file of files.videos) {
        try {
          const uploaded = await uploadToCloudinary(file.buffer, `properties/${ownerId}/videos`);
          if (uploaded?.secure_url) newVideos.push(uploaded.secure_url);
        } catch (uploadError) {
          console.error(`Error uploading video:`, uploadError);
        }
      }
      property.videos = [...(property.videos || []), ...newVideos];
    }

    // Super Admin can update without changing status

    await property.save();

    res.status(200).json({
      message: "Property updated successfully",
      property
    });
  } catch (error) {
    console.error("Error updating property:", error);
    res.status(500).json({ 
      message: "Failed to update property",
      error: error.message 
    });
  }
};

/**
 * REQUEST TO DISABLE PROPERTY
 * Property Owner can request to disable their property (requires Super Admin approval)
 */
export const requestDisableProperty = async (req, res) => {
  try {
    const owner = req.user;
    const { id } = req.params;
    const { reason } = req.body;

    const property = await Property.findById(id).populate("owner", "fullName email");
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.owner._id.toString() !== owner._id.toString()) {
      return res.status(403).json({ 
        message: "You don't have permission to request disable for this property" 
      });
    }

    // Check if property is already disabled or has a pending disable request
    if (property.status === "Disabled" || property.disableRequested === true) {
      return res.status(400).json({ 
        message: "Property is already disabled or has a pending disable request" 
      });
    }

    // Mark property as having a disable request
    property.disableRequested = true;
    property.disableRequestReason = reason || "No reason provided";
    property.disableRequestedAt = new Date();
    await property.save();

    // Find Super Admin to send email
    const superAdminRole = await Role.findOne({ name: "Super_Admin" });
    const superAdmins = await User.find({ role: superAdminRole._id })
      .select("email fullName");

    // Send email to super admin(s)
    const superAdminEmail = process.env.SUPER_ADMIN_EMAIL || "hatemel3arby@gmail.com";
    if (!superAdminEmail) {
      console.warn("⚠️ SUPER_ADMIN_EMAIL not set in environment variables");
    }
    try {
      await sendNotificationEmail({
        to: superAdminEmail,
        subject: `Property Disable Request - ${property.title?.en || property.title || 'Property'}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #333;">Property Disable Request</h2>
            <p>A property owner has requested to disable their property.</p>
            <div style="background-color: #f5f5f5; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <h3 style="margin-top: 0;">Property Details:</h3>
              <p><strong>Property Title (EN):</strong> ${property.title?.en || property.title || 'N/A'}</p>
              <p><strong>Property Title (AR):</strong> ${property.title?.ar || property.title || 'N/A'}</p>
              <p><strong>Property ID:</strong> ${property._id}</p>
              <p><strong>Location (EN):</strong> ${property.address?.en || property.address || 'N/A'}, ${property.city?.en || property.city || ''}, ${property.country?.en || property.country || ''}</p>
              <p><strong>Location (AR):</strong> ${property.address?.ar || property.address || 'N/A'}, ${property.city?.ar || property.city || ''}, ${property.country?.ar || property.country || ''}</p>
              <p><strong>Current Status:</strong> ${property.status}</p>
            </div>
            <div style="background-color: #fff3cd; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <h3 style="margin-top: 0;">Owner Details:</h3>
              <p><strong>Name:</strong> ${property.owner.fullName}</p>
              <p><strong>Email:</strong> ${property.owner.email}</p>
            </div>
            <div style="background-color: #e7f3ff; padding: 15px; border-radius: 5px; margin: 20px 0;">
              <h3 style="margin-top: 0;">Disable Request:</h3>
              <p><strong>Reason:</strong> ${property.disableRequestReason}</p>
              <p><strong>Requested At:</strong> ${new Date(property.disableRequestedAt).toLocaleString()}</p>
            </div>
            <p style="margin-top: 20px;">
              Please review this request in the Super Admin dashboard and take appropriate action.
            </p>
            <p style="color: #999; font-size: 12px; margin-top: 20px;">
              This is an automated notification from Host Global Property Management System.
            </p>
          </div>
        `
      });
      console.log(`✅ Disable request email sent to ${superAdminEmail}`);
    } catch (emailError) {
      console.error("Error sending disable request email:", emailError);
      // Don't fail the request if email fails
    }

    res.status(200).json({
      message: "Disable request submitted successfully. Super Admin will review your request.",
      property: {
        id: property._id,
        title: property.title,
        status: property.status,
        disableRequested: property.disableRequested
      }
    });
  } catch (error) {
    console.error("Error requesting property disable:", error);
    res.status(500).json({ 
      message: "Failed to submit disable request",
      error: error.message 
    });
  }
};

/**
 * DELETE PROPERTY
 * Property Owner can delete their own properties
 */
export const deleteProperty = async (req, res) => {
  try {
    const owner = req.user;
    const { id } = req.params;

    const property = await Property.findById(id);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.owner.toString() !== owner._id.toString()) {
      return res.status(403).json({ message: "You don't have permission to delete this property" });
    }

    await Property.findByIdAndDelete(id);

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
