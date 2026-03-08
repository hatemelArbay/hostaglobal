/**
 * Property Closure Scheduler
 * Automatically updates property status when closure periods start/end
 */

import Property from "../models/Property.js";
import PropertyClosureRequest from "../models/PropertyClosureRequest.js";

/**
 * Check and update property statuses based on active closure periods
 * This should be called daily (via cron job or scheduled task)
 */
export const updatePropertyStatusesForClosures = async () => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Find all approved closure requests that are currently active
    const activeClosures = await PropertyClosureRequest.find({
      status: "Approved",
      startDate: { $lte: today },
      endDate: { $gte: today }
    }).populate("property");

    // Set properties to OnClosure when they have an active closure (property with owner, not for rent)
    for (const closure of activeClosures) {
      if (closure.property && closure.property.status !== "OnClosure" && closure.property.status !== "Closed") {
        if (closure.property.status === "Active" || closure.property.status === "Approved") {
          closure.property.statusBeforeClosure = closure.property.status;
          closure.property.status = "OnClosure";
          await closure.property.save();
        } else if (!closure.property.statusBeforeClosure) {
          closure.property.statusBeforeClosure = closure.property.status;
          closure.property.status = "OnClosure";
          await closure.property.save();
        }
      }
    }

    // Restore status when closure end date has passed (property no longer in closure)
    const onClosureProperties = await Property.find({
      status: { $in: ["OnClosure", "Closed"] },
      statusBeforeClosure: { $exists: true, $ne: null }
    });

    for (const property of onClosureProperties) {
      const activeClosure = await PropertyClosureRequest.findOne({
        property: property._id,
        status: "Approved",
        startDate: { $lte: today },
        endDate: { $gte: today }
      });

      if (!activeClosure) {
        property.status = property.statusBeforeClosure || "Active";
        property.statusBeforeClosure = undefined;
        await property.save();
      }
    }

    console.log(`Property closure status update completed. Active closures: ${activeClosures.length} (properties set to OnClosure until end date).`);
  } catch (error) {
    console.error("Error updating property statuses for closures:", error);
  }
};

/**
 * Initialize closure status check on server start
 * This ensures properties are correctly marked as Closed if closure has already started
 */
export const initializeClosureStatuses = async () => {
  try {
    await updatePropertyStatusesForClosures();
    console.log("Property closure statuses initialized");
  } catch (error) {
    console.error("Error initializing closure statuses:", error);
  }
};
