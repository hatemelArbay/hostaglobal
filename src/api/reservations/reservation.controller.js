// src/api/reservations/reservation.controller.js
import mongoose from "mongoose";
import Reservation from "../../models/Reservation.js";
import Property from "../../models/Property.js";
import Criteria from "../../models/Criteria.js";
import Client from "../../models/Client.js";
import PromoCode from "../../models/PromoCode.js";
import Package from "../../models/Package.js";
import User from "../../models/User.js";
import PropertyClosureRequest from "../../models/PropertyClosureRequest.js";
import SystemSettings from "../../models/SystemSettings.js";
import { sendNotificationEmail, getDisplayTitle, getDisplayAddress, getDisplayCity, getDisplayCountry } from "../../utils/email.js";
import cloudinary from "../../config/cloudinary.js";

/** Get early checkout settings (fee type/value, refund days). Defaults if not set. */
async function getEarlyCheckoutSettings() {
  const doc = await SystemSettings.findOne({ key: "earlyCheckout" }).lean();
  const v = doc?.value || {};
  return {
    feeType: v.feeType || "percentage",
    feeValue: typeof v.feeValue === "number" ? v.feeValue : 10,
    refundDaysMin: typeof v.refundDaysMin === "number" ? v.refundDaysMin : 10,
    refundDaysMax: typeof v.refundDaysMax === "number" ? v.refundDaysMax : 14,
  };
}

/** Get late checkout settings (fee type/value). Defaults if not set. */
async function getLateCheckoutSettings() {
  const doc = await SystemSettings.findOne({ key: "lateCheckout" }).lean();
  const v = doc?.value || {};
  return {
    feeType: v.feeType || "percentage",
    feeValue: typeof v.feeValue === "number" ? v.feeValue : 10,
  };
}

/** Get cancellation policy settings. Defaults if not set. */
async function getCancellationPolicySettings() {
  const doc = await SystemSettings.findOne({ key: "cancellationPolicy" }).lean();
  const v = doc?.value || {};
  return {
    feeType: v.feeType || "percentage",
    feeValue: typeof v.feeValue === "number" ? v.feeValue : 10,
  };
}

/**
 * CREATE RESERVATION
 * Clients can create reservations, Admins and Super Admins can create on behalf of clients
 */
export const createReservation = async (req, res) => {
  try {
    const {
      propertyId,
      clientId,
      checkInDate,
      checkOutDate,
      numberOfGuests,
      promoCodeId,
      packageId,
      specialRequests,
      bookingSource,
      bookingAgentId,
      earlyCheckInHours,
      lateCheckOutHours,
      requestedCheckInTime
    } = req.body;

    // Validation
    if (!propertyId || !checkInDate || !checkOutDate || !numberOfGuests) {
      return res.status(400).json({
        message: "Missing required fields: propertyId, checkInDate, checkOutDate, numberOfGuests"
      });
    }

    // Determine client ID
    let finalClientId = clientId;
    if (req.user.type === "client") {
      finalClientId = req.user.id;
    } else if (!clientId && (req.user.role === "Admin" || req.user.role === "Super_Admin" || req.user.role === "Super Admin")) {
      return res.status(400).json({
        message: "clientId is required when creating reservation as admin"
      });
    }

    // Validate dates
    // Parse dates properly to avoid timezone issues
    // If date is a string in YYYY-MM-DD format, parse it as local date
    let checkIn, checkOut;
    if (typeof checkInDate === 'string' && checkInDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
      // Parse YYYY-MM-DD as local date (not UTC)
      const [year, month, day] = checkInDate.split('-').map(Number);
      checkIn = new Date(year, month - 1, day);
    } else {
      checkIn = new Date(checkInDate);
    }
    
    if (typeof checkOutDate === 'string' && checkOutDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
      const [year, month, day] = checkOutDate.split('-').map(Number);
      checkOut = new Date(year, month - 1, day);
    } else {
      checkOut = new Date(checkOutDate);
    }
    
    const now = new Date();
    
    // Normalize dates to midnight (start of day) for comparison - use local timezone consistently
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const checkInNormalized = new Date(checkIn.getFullYear(), checkIn.getMonth(), checkIn.getDate());

    // Allow same-day check-ins (checkInNormalized >= today)
    // This allows check-ins for today or future dates
    // Compare using getTime() to avoid any timezone issues
    if (checkInNormalized.getTime() < today.getTime()) {
      return res.status(400).json({
        message: `Check-in date cannot be in the past. Check-in: ${checkInNormalized.toISOString().split('T')[0]}, Today: ${today.toISOString().split('T')[0]}`
      });
    }

    if (checkOut <= checkIn) {
      return res.status(400).json({
        message: "Check-out date must be after check-in date"
      });
    }

    if (numberOfGuests < 1) {
      return res.status(400).json({
        message: "Number of guests must be at least 1"
      });
    }

    // Check if property exists and is approved
    const property = await Property.findById(propertyId)
      .populate("assignedCheckInOutAgent", "fullName phone companyNumber relevantPhoneNumbers")
      .populate("assignedInspector", "fullName phone companyNumber relevantPhoneNumbers");

    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.status !== "Approved" && property.status !== "Active") {
      return res.status(400).json({
        message: `Property is not available for booking. Current status: ${property.status}`
      });
    }

    // Verify property has a check-in/check-out agent assigned
    if (!property.assignedCheckInOutAgent) {
      return res.status(400).json({
        message: "Property is not ready for booking. A check-in/check-out agent must be assigned before reservations can be made."
      });
    }

    // Check if client exists
    const client = await Client.findById(finalClientId);
    if (!client) {
      return res.status(404).json({ message: "Client not found" });
    }

    if (!client.isActive) {
      return res.status(400).json({ message: "Client account is not active" });
    }

    // Check for date conflicts with existing reservations
    const conflict = await Reservation.checkDateConflict(propertyId, checkIn, checkOut);
    if (conflict) {
      return res.status(409).json({
        message: "Property is already booked for the selected dates",
        conflictingReservation: {
          id: conflict._id,
          checkInDate: conflict.checkInDate,
          checkOutDate: conflict.checkOutDate
        }
      });
    }

    // If early check-in requested, verify it is allowed (no other check-in that day, no late checkout from previous guest)
    const earlyHours = Math.max(0, Number(earlyCheckInHours) || 0);
    if (earlyHours > 0) {
      const checkInYMD = checkIn.toISOString ? checkIn.toISOString().split("T")[0] : `${checkIn.getFullYear()}-${String(checkIn.getMonth() + 1).padStart(2, "0")}-${String(checkIn.getDate()).padStart(2, "0")}`;
      const sameDayCheckIn = await Reservation.findOne({
        property: propertyId,
        status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
        $expr: { $eq: [{ $dateToString: { date: "$checkInDate", format: "%Y-%m-%d" } }, checkInYMD] }
      }).select("_id");
      if (sameDayCheckIn) {
        return res.status(400).json({
          message: "Early check-in is not available: another guest is checking in on this date."
        });
      }
      const checkoutSameDay = await Reservation.findOne({
        property: propertyId,
        status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
        $expr: { $eq: [{ $dateToString: { date: "$checkOutDate", format: "%Y-%m-%d" } }, checkInYMD] },
        lateCheckOutHours: { $exists: true, $gt: 0 }
      }).select("lateCheckOutHours");
      if (checkoutSameDay) {
        return res.status(400).json({
          message: "Early check-in is not available: previous guest has late checkout on this date."
        });
      }
    }

    // Check for approved closure requests that overlap with the requested dates
    const closureConflict = await PropertyClosureRequest.findOne({
      property: propertyId,
      status: "Approved",
      $or: [
        {
          startDate: { $lte: checkOut },
          endDate: { $gte: checkIn }
        }
      ]
    });

    if (closureConflict) {
      return res.status(409).json({
        message: "Property is closed for the selected dates due to an approved closure request",
        closureRequest: {
          id: closureConflict._id,
          startDate: closureConflict.startDate,
          endDate: closureConflict.endDate
        }
      });
    }

    // Partial package: user can only book a complete package or dates outside packages
    if (property.packages && property.packages.length > 0) {
      const propertyPackages = await Package.find({ _id: { $in: property.packages }, isActive: true })
        .select("selectedDates")
        .lean();
      const toYMD = (d) => {
        const x = new Date(d);
        const y = x.getFullYear();
        const m = String(x.getMonth() + 1).padStart(2, "0");
        const day = String(x.getDate()).padStart(2, "0");
        return `${y}-${m}-${day}`;
      };
      const stayNights = new Set();
      for (let d = new Date(checkIn); d < checkOut; d.setDate(d.getDate() + 1)) {
        stayNights.add(toYMD(d));
      }
      for (const pkg of propertyPackages) {
        const dates = pkg.selectedDates || [];
        if (dates.length === 0) continue;
        const sorted = dates.map((d) => toYMD(new Date(d))).filter(Boolean).sort();
        if (sorted.length === 0) continue;
        const pkgStart = sorted[0];
        const pkgEnd = sorted[sorted.length - 1];
        const pkgNights = new Set();
        const start = new Date(pkgStart + "T12:00:00");
        const end = new Date(pkgEnd + "T12:00:00");
        for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
          pkgNights.add(toYMD(d));
        }
        const overlap = [...pkgNights].filter((ymd) => stayNights.has(ymd));
        if (overlap.length === 0) continue;
        if (overlap.length < pkgNights.size) {
          return res.status(400).json({
            message: "Partial package booking is not allowed. You must book the full package dates (all nights of the package) or only dates outside any package."
          });
        }
      }
    }

    // Calculate pricing
    const numberOfNights = Math.ceil((checkOut - checkIn) / (1000 * 60 * 60 * 24));
    const pricePerNight = property.price || 0;
    const subtotal = pricePerNight * numberOfNights;
    const insurancePrice = property.insurancePrice || 0;
    let discountAmount = 0;
    let promoCode = null;
    let packageUsed = null;

    // Apply promo code if provided
    if (promoCodeId) {
      const promo = await PromoCode.findById(promoCodeId);
      if (promo && promo.isActive) {
        const now = new Date();
        if (now >= promo.validFrom && now <= promo.validUntil) {
          // Check if promo code applies to this property
          const appliesToProperty =
            promo.applicableProperties.length === 0 ||
            promo.applicableProperties.some(id => id.toString() === propertyId);

          const appliesToPropertyType =
            promo.applicablePropertyTypes.length === 0 ||
            promo.applicablePropertyTypes.includes(property.propertyType);

          if (appliesToProperty && appliesToPropertyType) {
            // Check minimum amount
            if (subtotal >= promo.minimumAmount) {
              // Check usage limits
              if (!promo.maxUses || promo.usedCount < promo.maxUses) {
                // Check per-user limit
                const userReservations = await Reservation.countDocuments({
                  client: finalClientId,
                  "pricing.promoCode": promoCodeId
                });

                if (userReservations < promo.maxUsesPerUser) {
                  promoCode = promoCodeId;

                  // Calculate discount
                  if (promo.discountType === "percentage") {
                    discountAmount = (subtotal * promo.discountValue) / 100;
                    if (promo.maxDiscountAmount) {
                      discountAmount = Math.min(discountAmount, promo.maxDiscountAmount);
                    }
                  } else {
                    discountAmount = promo.discountValue;
                  }

                  discountAmount = Math.min(discountAmount, subtotal);
                }
              }
            }
          }
        }
      }
    }

    // Apply package if provided – package price is TOTAL for the full package; extra nights use per-night rate
    if (packageId) {
      const packageData = await Package.findById(packageId);
      if (packageData && packageData.isActive && packageData.properties.some(id => id.toString() === propertyId)) {
        const packageDates = (packageData.selectedDates || []).map(d => new Date(d).toDateString());
        const bookingDates = [];
        for (let d = new Date(checkIn); d < checkOut; d.setDate(d.getDate() + 1)) {
          bookingDates.push(d.toDateString());
        }
        const hasOverlap = bookingDates.some(date => packageDates.includes(date));
        if (hasOverlap) {
          packageUsed = packageId;
          const packageTotalPrice = Number(packageData.price) || 0;
          const pkgDates = (packageData.selectedDates || []).map(d => new Date(d));
          const pkgStart = pkgDates.length ? new Date(Math.min(...pkgDates.map(d => d.getTime()))) : null;
          const pkgEnd = pkgDates.length ? new Date(Math.max(...pkgDates.map(d => d.getTime()))) : null;
          const packageNightCount = pkgStart && pkgEnd
            ? Math.ceil((pkgEnd - pkgStart) / (1000 * 60 * 60 * 24))
            : 0;
          if (numberOfNights <= packageNightCount) {
            subtotal = packageTotalPrice;
          } else {
            const extraNights = numberOfNights - packageNightCount;
            subtotal = packageTotalPrice + extraNights * pricePerNight;
          }
          discountAmount = 0;
        }
      }
    }

    const extraFeesPerPerson = property.extraFeesPerPerson || 0;
    const includedGuests = property.maxGuests != null ? property.maxGuests : 1;
    const extraGuestsFee = numberOfGuests > includedGuests
      ? (numberOfGuests - includedGuests) * extraFeesPerPerson * numberOfNights
      : 0;

    // Early check-in / late checkout: fee is per hour as % of price per night (effective rate = subtotal/nights)
    const lateHours = Math.max(0, Number(lateCheckOutHours) || 0);
    const effectivePricePerNight = numberOfNights > 0 ? subtotal / numberOfNights : pricePerNight;
    const earlyCheckInFeePct = property.earlyCheckInFeePercentage != null ? Number(property.earlyCheckInFeePercentage) : 0;
    const lateCheckOutFeePct = property.lateCheckOutFeePercentage != null ? Number(property.lateCheckOutFeePercentage) : 0;
    const hourlyRate = effectivePricePerNight / 24;
    const earlyCheckInFeeAmount = earlyHours > 0 && earlyCheckInFeePct > 0
      ? earlyHours * hourlyRate * (earlyCheckInFeePct / 100)
      : 0;
    const lateCheckOutFeeAmount = lateHours > 0 && lateCheckOutFeePct > 0
      ? lateHours * hourlyRate * (lateCheckOutFeePct / 100)
      : 0;

    const totalBeforeTax = subtotal + insurancePrice + extraGuestsFee - discountAmount + earlyCheckInFeeAmount + lateCheckOutFeeAmount;
    const taxAmount = 0; // Add tax calculation if needed
    const totalAmount = totalBeforeTax + taxAmount;

    // Build requested check-in time from check-in date + time (if provided)
    let requestedCheckInTimeDate = null;
    if (requestedCheckInTime && typeof requestedCheckInTime === 'string' && /^\d{1,2}:\d{2}/.test(requestedCheckInTime)) {
      const [hours, minutes] = requestedCheckInTime.split(':').map(Number);
      requestedCheckInTimeDate = new Date(checkIn);
      requestedCheckInTimeDate.setUTCHours(hours, minutes || 0, 0, 0);
    }

    // Create reservation
    const reservation = new Reservation({
      property: propertyId,
      client: finalClientId,
      checkInDate: checkIn,
      checkOutDate: checkOut,
      numberOfGuests,
      earlyCheckInHours: earlyHours,
      lateCheckOutHours: lateHours,
      ...(requestedCheckInTimeDate && { requestedCheckInTime: requestedCheckInTimeDate }),
      pricing: {
        pricePerNight,
        numberOfNights,
        subtotal,
        insurancePrice,
        discountAmount,
        earlyCheckInFee: earlyCheckInFeeAmount,
        lateCheckOutFee: lateCheckOutFeeAmount,
        promoCode,
        package: packageUsed,
        totalBeforeTax,
        taxAmount,
        totalAmount,
        currency: "EGP"
      },
      status: "Confirmed",
      payment: {
        status: "Paid",
        amountPaid: totalAmount,
        paidAt: new Date()
      },
      specialRequests,
      bookingSource: bookingSource || "Website",
      bookingAgent: bookingAgentId || null,
      // Assign the agent from the property (use _id if populated object, otherwise use the ID directly)
      assignedCheckInOutAgent: property.assignedCheckInOutAgent 
        ? (property.assignedCheckInOutAgent._id || property.assignedCheckInOutAgent)
        : null
    });

    await reservation.save();

    // Populate references for response and email
    await reservation.populate([
      {
        path: "property",
        select: "title address city propertyType price wifiName wifiPassword accessCode assignedCheckInOutAgent assignedInspector owner",
        populate: [
          { path: "assignedCheckInOutAgent", select: "fullName phone companyNumber relevantPhoneNumbers" },
          { path: "assignedInspector", select: "fullName phone companyNumber relevantPhoneNumbers" },
          { path: "owner", select: "email fullName" }
        ]
      },
      { path: "client", select: "email phone fullName firstName lastName" },
      { path: "pricing.promoCode", select: "code name" },
      { path: "pricing.package", select: "name price" }
    ]);

    // Send confirmation emails to client and property owner (no inspector details, wifi, or passcode)
    try {
      const property = reservation.property;
      const client = reservation.client;
      const clientName = client.fullName || [client.firstName, client.lastName].filter(Boolean).join(" ") || "Valued Guest";

      // Format dates
      const checkInFormatted = new Date(reservation.checkInDate).toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
      });
      const checkOutFormatted = new Date(reservation.checkOutDate).toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
      });

      // Build location string (English only, no [object Object])
      const locationStr = [getDisplayAddress(property), getDisplayCity(property), getDisplayCountry(property)].filter(Boolean).join(", ");
      const location = locationStr || "Location details available upon check-in";
      const propTitle = getDisplayTitle(property);

      const reservationDetailsHtml = `
        <div style="background-color: white; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #4CAF50;">
          <h3 style="margin-top: 0; color: #333;">Reservation Details</h3>
          <p style="margin: 10px 0;"><strong>Reservation Number:</strong> <span style="color: #4CAF50; font-weight: bold;">${reservation.reservationNumber}</span></p>
          <p style="margin: 10px 0;"><strong>Property:</strong> ${propTitle}</p>
          <p style="margin: 10px 0;"><strong>Check-in:</strong> ${checkInFormatted}</p>
          <p style="margin: 10px 0;"><strong>Check-out:</strong> ${checkOutFormatted}</p>
          <p style="margin: 10px 0;"><strong>Number of Guests:</strong> ${reservation.numberOfGuests}</p>
          <p style="margin: 10px 0;"><strong>Total Amount:</strong> <span style="color: #4CAF50; font-size: 18px; font-weight: bold;">${reservation.pricing.totalAmount} ${reservation.pricing.currency}</span></p>
        </div>

        <div style="background-color: #e3f2fd; border-left: 4px solid #2196F3; padding: 15px; margin: 20px 0; border-radius: 4px;">
          <h3 style="margin: 0 0 10px 0; color: #1976d2;">📍 Property Location</h3>
          <p style="margin: 0; font-size: 16px; color: #333;">${location}</p>
        </div>

        <div style="background-color: white; padding: 15px; border-radius: 5px; margin: 20px 0; border: 1px solid #ddd;">
          <h3 style="margin-top: 0; color: #333;">Important Information</h3>
          <ul style="color: #666; line-height: 1.8;">
            <li>Please arrive at the check-in time specified in your reservation</li>
            <li>WiFi and access details will be provided at check-in</li>
            <li>Keep your reservation number handy for reference</li>
          </ul>
        </div>
      `;

      // Email to client
      await sendNotificationEmail({
        to: client.email,
        subject: `Reservation Confirmed - ${reservation.reservationNumber}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="background-color: #4CAF50; color: white; padding: 20px; border-radius: 5px 5px 0 0;">
              <h2 style="margin: 0;">Reservation Confirmed!</h2>
            </div>
            <div style="background-color: #f9f9f9; padding: 20px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 5px 5px;">
              <p>Dear ${clientName},</p>
              <p>Your reservation has been confirmed! We're excited to host you.</p>
              ${reservationDetailsHtml}
              <p>If you have any questions or need assistance, please don't hesitate to contact our support team.</p>
              <p style="margin-top: 30px;">Best regards,<br><strong>Host Global Team</strong></p>
            </div>
          </div>
        `
      });
      console.log(`✅ Reservation confirmation email sent to client ${client.email}`);

      // Email to property owner
      const owner = property.owner;
      if (owner && owner.email) {
        await sendNotificationEmail({
          to: owner.email,
          subject: `New Booking - ${reservation.reservationNumber} - ${propTitle}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <div style="background-color: #2196F3; color: white; padding: 20px; border-radius: 5px 5px 0 0;">
                <h2 style="margin: 0;">New Booking for Your Property</h2>
              </div>
              <div style="background-color: #f9f9f9; padding: 20px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 5px 5px;">
                <p>Dear ${owner.fullName || "Property Owner"},</p>
                <p>A new reservation has been made for your property.</p>
                ${reservationDetailsHtml}
                <p>If you have any questions, please contact our support team.</p>
                <p style="margin-top: 30px;">Best regards,<br><strong>Host Global Team</strong></p>
              </div>
            </div>
          `
        });
        console.log(`✅ New booking notification email sent to property owner ${owner.email}`);
      }
    } catch (emailError) {
      console.error("Error sending reservation confirmation email:", emailError);
      // Don't fail the request if email fails
    }

    res.status(201).json({
      message: "Reservation created successfully",
      reservation
    });
  } catch (error) {
    console.error("Error creating reservation:", error);
    res.status(500).json({
      message: "Failed to create reservation",
      error: error.message
    });
  }
};

/**
 * Validate promo code (authenticated clients)
 * GET /promo-code/validate?code=XXX&propertyId=YYY&amount=ZZZ
 * Returns { valid, promoCodeId, discountAmount, code, message }
 */
export const validatePromoCode = async (req, res) => {
  try {
    const { code, propertyId, amount } = req.query;
    if (!code || !code.trim()) {
      return res.status(400).json({ valid: false, message: "Promo code is required" });
    }
    if (!propertyId) {
      return res.status(400).json({ valid: false, message: "Property is required" });
    }
    const subtotal = parseFloat(amount);
    if (isNaN(subtotal) || subtotal < 0) {
      return res.status(400).json({ valid: false, message: "Valid amount is required" });
    }

    const promo = await PromoCode.findOne({ code: code.trim().toUpperCase() });
    if (!promo) {
      return res.status(200).json({ valid: false, message: "Invalid or expired promo code" });
    }
    if (!promo.isActive) {
      return res.status(200).json({ valid: false, message: "This promo code is no longer active" });
    }

    const now = new Date();
    if (now < promo.validFrom) {
      return res.status(200).json({ valid: false, message: "This promo code is not yet valid" });
    }
    if (now > promo.validUntil) {
      return res.status(200).json({ valid: false, message: "This promo code has expired" });
    }

    const property = await Property.findById(propertyId);
    if (!property) {
      return res.status(404).json({ valid: false, message: "Property not found" });
    }

    const appliesToProperty =
      !promo.applicableProperties?.length ||
      promo.applicableProperties.some(id => id.toString() === propertyId);
    const appliesToPropertyType =
      !promo.applicablePropertyTypes?.length ||
      promo.applicablePropertyTypes.includes(property.propertyType);
    if (!appliesToProperty || !appliesToPropertyType) {
      return res.status(200).json({ valid: false, message: "This promo code does not apply to this property" });
    }

    const minAmount = promo.minimumAmount ?? 0;
    if (subtotal < minAmount) {
      return res.status(200).json({
        valid: false,
        message: `Minimum booking amount for this code is ${minAmount} EGP`
      });
    }

    if (promo.maxUses != null && promo.usedCount >= promo.maxUses) {
      return res.status(200).json({ valid: false, message: "This promo code has reached its usage limit" });
    }

    const clientId = req.user?.type === "client" ? req.user.id : null;
    if (clientId) {
      const userReservations = await Reservation.countDocuments({
        client: clientId,
        "pricing.promoCode": promo._id
      });
      if (promo.maxUsesPerUser != null && userReservations >= promo.maxUsesPerUser) {
        return res.status(200).json({ valid: false, message: "You have already used this promo code the maximum number of times" });
      }
    }

    let discountAmount = 0;
    if (promo.discountType === "percentage") {
      discountAmount = (subtotal * promo.discountValue) / 100;
      if (promo.maxDiscountAmount != null) {
        discountAmount = Math.min(discountAmount, promo.maxDiscountAmount);
      }
    } else {
      discountAmount = promo.discountValue;
    }
    discountAmount = Math.min(discountAmount, subtotal);

    return res.status(200).json({
      valid: true,
      promoCodeId: promo._id,
      discountAmount,
      code: promo.code
    });
  } catch (error) {
    console.error("Error validating promo code:", error);
    return res.status(500).json({ valid: false, message: "Failed to validate promo code" });
  }
};

/**
 * GET ALL RESERVATIONS
 * Admins and Super Admins can view all reservations
 * Clients can only view their own reservations
 */
export const getAllReservations = async (req, res) => {
  try {
    const {
      status,
      propertyId,
      clientId,
      checkInDate,
      checkOutDate,
      page = 1,
      limit = 20,
      sortBy = "createdAt",
      sortOrder = "desc"
    } = req.query;

    // Build query
    const query = {};

    // Role-based filtering
    if (req.user.type === "client") {
      query.client = req.user.id;
    } else if (req.user.role === "Admin" || req.user.role === "Super_Admin" || req.user.role === "Super Admin") {
      // Admins can filter by client or property
      if (clientId) query.client = clientId;
      if (propertyId) query.property = propertyId;
    } else if (req.user.role === "Check-In/Check-Out Agent") {
      // Check-in agents can only see reservations assigned to them
      query.assignedCheckInOutAgent = req.user.id;
    } else {
      return res.status(403).json({
        message: "Forbidden: You do not have permission to view reservations"
      });
    }

    // Additional filters
    if (status) query.status = status;
    if (checkInDate) query.checkInDate = { $gte: new Date(checkInDate) };
    if (checkOutDate) query.checkOutDate = { $lte: new Date(checkOutDate) };

    // Pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sort = { [sortBy]: sortOrder === "asc" ? 1 : -1 };

    // Execute query
    const reservations = await Reservation.find(query)
      .populate({
        path: "property",
        select: "title address city propertyType price criteria assignedCheckInOutAgent",
        populate: { path: "assignedCheckInOutAgent", select: "fullName email phone" }
      })
      .populate("client", "email phone fullName firstName lastName")
      .populate("assignedCheckInOutAgent", "fullName email phone")
      .populate("bookingAgent", "fullName email")
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Reservation.countDocuments(query);

    res.status(200).json({
      message: "Reservations retrieved successfully",
      reservations,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / parseInt(limit))
      }
    });
  } catch (error) {
    console.error("Error fetching reservations:", error);
    res.status(500).json({
      message: "Failed to fetch reservations",
      error: error.message
    });
  }
};

/**
 * GET RESERVATION BY ID
 */
export const getReservationById = async (req, res) => {
  try {
    const { id } = req.params;

    // Reject invalid IDs (e.g. mock "booking-1") to avoid CastError
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    const reservation = await Reservation.findById(id)
      .populate({
        path: "property",
        populate: { path: "assignedCheckInOutAgent", select: "fullName email phone" }
      })
      .populate("client", "fullName firstName lastName email phone")
      .populate("assignedCheckInOutAgent", "fullName email phone")
      .populate("bookingAgent", "fullName email")
      .populate("checkIn.checkedInBy", "fullName email phone")
      .populate("checkOut.checkedOutBy", "fullName email phone")
      .populate("housekeeping.startedBy", "fullName email")
      .populate("housekeeping.completedBy", "fullName email")
      .populate("pricing.promoCode")
      .populate("pricing.package");

    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    // Check permissions (reservation.client may be populated → ._id, or raw ObjectId)
    const reservationClientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    const currentUserId = req.user?.id?.toString?.();
    if (req.user.type === "client" && reservationClientId && currentUserId && reservationClientId !== currentUserId) {
      return res.status(403).json({
        message: "Forbidden: You can only view your own reservations"
      });
    }

    // Convert to plain object so checkIn.guests and nested subdocuments serialize correctly
    let reservationData = reservation.toObject ? reservation.toObject({ virtuals: false }) : reservation;

    // For clients viewing their own checked-in/checked-out reservation: attach criteria list with client prices
    const isClient = req.user?.type === "client";
    const isCheckedInOrOut = reservationData.status === "CheckedIn" || reservationData.status === "CheckedOut";
    if (isClient && isCheckedInOrOut) {
      const checkInCriteria = reservationData.checkIn?.criteriaConfirmed || [];
      if (checkInCriteria.length > 0) {
        const allCriteria = await Criteria.find({ isActive: true }).lean();
        const criteriaByName = {};
        for (const c of allCriteria) {
          const nameEn = (c.name?.en || "").trim().toLowerCase();
          const nameAr = (c.name?.ar || "").trim();
          if (nameEn) criteriaByName[nameEn] = c;
          if (nameAr) criteriaByName[nameAr] = c;
        }
        const criteriaWithPrices = checkInCriteria.map((cc) => {
          const nameEn = (cc.criterionName || "").trim().toLowerCase();
          const nameAr = (cc.criterionNameAr || "").trim();
          const matched = criteriaByName[nameEn] || criteriaByName[nameAr];
          const clientPrice = matched?.clientPrice != null ? Number(matched.clientPrice) : 0;
          return {
            name: cc.criterionName || cc.criterionNameAr || "",
            nameAr: cc.criterionNameAr || cc.criterionName || "",
            category: cc.category || "",
            quantifiable: !!cc.quantifiable,
            quantity: cc.quantity ?? 1,
            clientPrice
          };
        });
        reservationData = { ...reservationData, criteriaWithPrices };
      }
    }

    res.status(200).json({
      message: "Reservation retrieved successfully",
      reservation: reservationData
    });
  } catch (error) {
    console.error("Error fetching reservation:", error);
    res.status(500).json({
      message: "Failed to fetch reservation",
      error: error.message
    });
  }
};

/**
 * Helper: parse YYYY-MM-DD to Date at midnight (local)
 */
function parseDateYMD(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/**
 * Helper: convert any date (ISO string or Date object) to local calendar date at midnight
 * NEVER use toISOString().slice(0,10) for Date objects - it returns UTC and shifts dates
 */
function toLocalDate(dateInput) {
  if (!dateInput) return null;
  if (typeof dateInput === 'string') {
    const [y, m, d] = dateInput.slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * GET early checkout availability – check if property is not booked on the new checkout date
 */
export const checkEarlyCheckoutAvailability = async (req, res) => {
  try {
    const { id } = req.params;
    const { newCheckOutDate: newCheckOutDateStr } = req.query;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(id)
      .populate("property", "price insurancePrice")
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const clientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    if (req.user.type === "client" && clientId !== req.user.id?.toString?.()) {
      return res.status(403).json({ message: "Forbidden: You can only check your own reservation" });
    }
    if (!["Confirmed", "CheckedIn"].includes(reservation.status)) {
      return res.status(400).json({
        isAvailable: false,
        message: "Early checkout can only be requested for confirmed or checked-in reservations"
      });
    }
    const newCheckOut = parseDateYMD(newCheckOutDateStr);
    if (!newCheckOut) {
      return res.status(400).json({
        isAvailable: false,
        message: "Invalid newCheckOutDate. Use YYYY-MM-DD."
      });
    }
    // Use helper to avoid timezone issues when comparing dates
    const checkIn = toLocalDate(reservation.checkInDate);
    const currentCheckOut = toLocalDate(reservation.checkOutDate);
    const newCheckOutLocal = toLocalDate(newCheckOut);
    
    if (newCheckOutLocal.getTime() <= checkIn.getTime()) {
      return res.status(200).json({
        isAvailable: false,
        message: "New check-out date must be after check-in date"
      });
    }
    if (newCheckOutLocal.getTime() >= currentCheckOut.getTime()) {
      return res.status(200).json({
        isAvailable: false,
        message: "New check-out date must be before your current check-out date for early checkout"
      });
    }
    // Always allow early checkout by days - fees will be applied
    return res.status(200).json({
      isAvailable: true,
      message: "Early checkout is available for this date"
    });
  } catch (error) {
    console.error("Error checking early checkout availability:", error);
    res.status(500).json({
      message: "Failed to check availability",
      error: error.message
    });
  }
};

/**
 * GET add-days availability – check if extra nights are not booked by others
 */
export const checkAddDaysAvailability = async (req, res) => {
  try {
    const { id } = req.params;
    const { newCheckOutDate: newCheckOutDateStr } = req.query;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(id)
      .populate("property", "price insurancePrice")
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const clientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    if (req.user.type === "client" && clientId !== req.user.id?.toString?.()) {
      return res.status(403).json({ message: "Forbidden: You can only check your own reservation" });
    }
    if (!["Confirmed", "CheckedIn"].includes(reservation.status)) {
      return res.status(400).json({
        isAvailable: false,
        message: "Adding days can only be requested for confirmed or checked-in reservations"
      });
    }
    const newCheckOut = parseDateYMD(newCheckOutDateStr);
    if (!newCheckOut) {
      return res.status(400).json({
        isAvailable: false,
        message: "Invalid newCheckOutDate. Use YYYY-MM-DD."
      });
    }
    // Use helper to avoid timezone issues
    const currentCheckOutLocal = toLocalDate(reservation.checkOutDate);
    const newCheckOutLocal = toLocalDate(newCheckOut);
    
    if (newCheckOutLocal.getTime() <= currentCheckOutLocal.getTime()) {
      return res.status(200).json({
        isAvailable: false,
        message: "New check-out date must be after your current check-out date to add days"
      });
    }
    const propertyId = reservation.property._id || reservation.property;
    const conflict = await Reservation.checkDateConflict(
      propertyId,
      currentCheckOutLocal,
      newCheckOutLocal,
      reservation._id
    );
    if (conflict) {
      return res.status(200).json({
        isAvailable: false,
        message: "This property is already booked on one or more of the requested dates. Please choose different dates."
      });
    }
    return res.status(200).json({
      isAvailable: true,
      message: "The requested additional nights are available"
    });
  } catch (error) {
    console.error("Error checking add-days availability:", error);
    res.status(500).json({
      message: "Failed to check availability",
      error: error.message
    });
  }
};

/**
 * PATCH request early checkout – same-day (time only, no fee) or by-days (fee + refund, pending approval)
 * Body: { type: "sameDay" | "byDays", requestedCheckOutTime?: ISO string (same day), requestedCheckOutDate?: "YYYY-MM-DD" (by days) }
 */
export const requestEarlyCheckout = async (req, res) => {
  try {
    const { id } = req.params;
    const { type: earlyCheckoutType, requestedCheckOutTime: requestedTimeStr, requestedCheckOutTimeOfDay: requestedTimeOfDayStr, requestedCheckOutDate: newCheckOutDateStr } = req.body;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(id)
      .populate("property", "price insurancePrice")
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const clientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    if (req.user.type === "client" && clientId !== req.user.id?.toString?.()) {
      return res.status(403).json({ message: "Forbidden: You can only modify your own reservation" });
    }
    if (!["Confirmed", "CheckedIn"].includes(reservation.status)) {
      return res.status(400).json({
        message: "Early checkout can only be requested for confirmed or checked-in reservations"
      });
    }
    const currentCheckOut = new Date(reservation.checkOutDate);
    const currentCheckOutYMD = currentCheckOut.toISOString().slice(0, 10);

    if (earlyCheckoutType === "sameDay") {
      // Same-day: guest leaves at the chosen time on the checkout date (e.g. 8 AM instead of standard 12 PM).
      // Use time-of-day from client (HH:mm) and reservation checkout date to avoid timezone mismatch (client ISO date can be different calendar day in UTC).
      let hours = 0;
      let minutes = 0;
      if (requestedTimeOfDayStr && /^\d{1,2}:\d{2}(:\d{2})?$/.test(requestedTimeOfDayStr.trim())) {
        const parts = requestedTimeOfDayStr.trim().split(':');
        hours = parseInt(parts[0], 10) || 0;
        minutes = parseInt(parts[1], 10) || 0;
      } else if (requestedTimeStr) {
        const requestedTime = new Date(requestedTimeStr);
        hours = requestedTime.getUTCHours();
        minutes = requestedTime.getUTCMinutes();
      } else {
        return res.status(400).json({ message: "For same-day early checkout, requestedCheckOutTime or requestedCheckOutTimeOfDay (HH:mm) is required." });
      }
      if (hours >= 12) {
        return res.status(400).json({
          message: "Same-day early checkout must be before the standard checkout time (12:00 PM). Please choose a time before noon."
        });
      }
      // Build stored time from reservation checkout date + chosen time (so date always matches; no timezone mismatch).
      const requestedCheckOutTime = new Date(reservation.checkOutDate);
      requestedCheckOutTime.setUTCHours(hours, minutes, 0, 0);
      reservation.earlyCheckout = {
        type: "sameDay",
        status: "completed",
        requestedAt: new Date(),
        requestedCheckOutTime,
        originalCheckOutDate: currentCheckOut,
        completedAt: new Date()
      };
      await reservation.save();

      // Notify client and property owner by email
      const checkoutDateStr = requestedCheckOutTime.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      const checkoutTimeStr = requestedCheckOutTime.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
      const propTitle = getDisplayTitle(reservation.property);
      const clientName = reservation.client?.fullName || reservation.client?.email || "Guest";
      const emailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px;">
          <h2>Same-day early checkout confirmed</h2>
          <p>Your checkout time on your checkout date has been updated.</p>
          <p><strong>Reservation:</strong> ${reservation.reservationNumber}</p>
          <p><strong>Property:</strong> ${propTitle}</p>
          <p><strong>Check-out date:</strong> ${checkoutDateStr}</p>
          <p><strong>Check-out time:</strong> ${checkoutTimeStr} (instead of standard 12:00 PM)</p>
          <p>No fee applies. The check-in/check-out agent has been notified.</p>
        </div>
      `;
      if (reservation.client?.email) {
        try {
          await sendNotificationEmail({
            to: reservation.client.email,
            subject: `Early checkout time confirmed – ${reservation.reservationNumber}`,
            html: emailHtml
          });
        } catch (e) {
          console.error("Error sending same-day early checkout email to client:", e);
        }
      }
      const property = await Property.findById(reservation.property._id || reservation.property).populate("owner", "email fullName");
      if (property?.owner?.email) {
        try {
          await sendNotificationEmail({
            to: property.owner.email,
            subject: `Guest early checkout time – ${reservation.reservationNumber}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px;">
                <h2>Guest same-day early checkout</h2>
                <p>Guest ${clientName} has set an early checkout time on the checkout date.</p>
                <p><strong>Reservation:</strong> ${reservation.reservationNumber}</p>
                <p><strong>Property:</strong> ${propTitle}</p>
                <p><strong>Check-out date:</strong> ${checkoutDateStr}</p>
                <p><strong>Check-out time:</strong> ${checkoutTimeStr} (instead of standard 12:00 PM)</p>
                <p>No fee applies.</p>
              </div>
            `
          });
        } catch (e) {
          console.error("Error sending same-day early checkout email to property owner:", e);
        }
      }

      return res.status(200).json({
        message: "Same-day early checkout has been recorded. You may check out at the requested time. No fee applies. The check-in/check-out agent has been notified.",
        reservation
      });
    }

    if (earlyCheckoutType === "byDays") {
      // By-days: apply immediately – update checkout date, fee (from cancelled days only), refund, notify; no approval
      const newCheckOut = parseDateYMD(newCheckOutDateStr);
      if (!newCheckOut) {
        return res.status(400).json({ message: "Invalid requestedCheckOutDate. Use YYYY-MM-DD for early checkout by days." });
      }
      // Use helper to avoid timezone issues when comparing dates
      const checkInLocal = toLocalDate(reservation.checkInDate);
      const currentCheckOutLocal = toLocalDate(reservation.checkOutDate);
      const newCheckOutLocal = toLocalDate(newCheckOut);
      
      if (newCheckOutLocal.getTime() <= checkInLocal.getTime() || newCheckOutLocal.getTime() >= currentCheckOutLocal.getTime()) {
        return res.status(400).json({
          message: "For early checkout by days, the new check-out date must be after check-in and before your current check-out date."
        });
      }
      // Always allow early checkout by days - fees will be applied
      const settings = await getEarlyCheckoutSettings();
      const property = await Property.findById(reservation.property._id || reservation.property);
      const pricePerNight = reservation.pricing?.pricePerNight || property?.price || 0;
      // Cancelled days = unused nights (e.g. booked 4 days, checkout day 2 → 2 cancelled days)
      const cancelledNights = Math.round((currentCheckOutLocal - newCheckOutLocal) / (1000 * 60 * 60 * 24));
      const valueOfCancelledDays = pricePerNight * cancelledNights;
      // Fee: percentage or fixed, applied to the cancelled days value only (e.g. 10% of the 2 left days)
      let feeAmount = 0;
      if (settings.feeType === "percentage") {
        feeAmount = (valueOfCancelledDays * Math.min(100, Math.max(0, settings.feeValue))) / 100;
      } else {
        feeAmount = Math.min(valueOfCancelledDays, Math.max(0, settings.feeValue));
      }
      const refundAmount = Math.max(0, valueOfCancelledDays - feeAmount);

      const originalCheckOutDate = toLocalDate(reservation.checkOutDate);
      reservation.checkOutDate = newCheckOut;
      const numberOfNights = Math.round((newCheckOutLocal - checkInLocal) / (1000 * 60 * 60 * 24));
      const subtotal = pricePerNight * numberOfNights;
      const insurancePrice = property?.insurancePrice ?? reservation.pricing?.insurancePrice ?? 0;
      reservation.pricing.numberOfNights = numberOfNights;
      reservation.pricing.pricePerNight = pricePerNight;
      reservation.pricing.subtotal = subtotal;
      reservation.pricing.totalBeforeTax = Math.max(0, subtotal + insurancePrice - (reservation.pricing.discountAmount || 0) + (reservation.pricing.earlyCheckInFee || 0) + (reservation.pricing.lateCheckOutFee || 0));
      reservation.pricing.totalAmount = reservation.pricing.totalBeforeTax + (reservation.pricing.taxAmount || 0);

      reservation.earlyCheckout = {
        type: "byDays",
        status: "completed",
        requestedAt: new Date(),
        requestedCheckOutDate: newCheckOut,
        originalCheckOutDate,
        calculatedFeeAmount: feeAmount,
        calculatedRefundAmount: refundAmount,
        feeAmount,
        refundAmount,
        completedAt: new Date()
      };
      await reservation.save();

      const clientName = reservation.client?.fullName || reservation.client?.email || "Guest";
      const propTitle = getDisplayTitle(reservation.property);
      const newCheckOutStr = newCheckOut.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      const originalStr = originalCheckOutDate.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      const refundDays = `${settings.refundDaysMin}–${settings.refundDaysMax}`;
      if (reservation.client?.email) {
        try {
          await sendNotificationEmail({
            to: reservation.client.email,
            subject: `Early checkout applied – ${reservation.reservationNumber}`,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px;">
                <h2>Early checkout applied</h2>
                <p>Your early checkout by days has been applied.</p>
                <p><strong>Reservation:</strong> ${reservation.reservationNumber}</p>
                <p><strong>Property:</strong> ${propTitle}</p>
                <p><strong>Original check-out:</strong> ${originalStr}</p>
                <p><strong>New check-out:</strong> ${newCheckOutStr}</p>
                <p><strong>Fee (from cancelled days):</strong> ${feeAmount} EGP</p>
                <p><strong>Refund:</strong> ${refundAmount} EGP (processed within ${refundDays} business days)</p>
              </div>
            `
          });
        } catch (e) {
          console.error("Error sending early checkout email to client:", e);
        }
      }

      return res.status(200).json({
        message: "Early checkout by days has been applied. Your check-out date is updated. A fee was applied to the cancelled days; your refund will be processed within the configured timeframe. The check-in/check-out agent has been notified.",
        reservation,
        feeAmount,
        refundAmount,
        refundProcessingDays: `${settings.refundDaysMin}–${settings.refundDaysMax} days`
      });
    }

    return res.status(400).json({
      message: "Invalid type. Use sameDay (with requestedCheckOutTime) or byDays (with requestedCheckOutDate)."
    });
  } catch (error) {
    console.error("Error requesting early checkout:", error);
    res.status(500).json({
      message: "Failed to submit early checkout request",
      error: error.message
    });
  }
};

/**
 * GET early checkout settings (for client: fee info and refund timeframe; no sensitive admin data)
 */
export const getEarlyCheckoutSettingsForClient = async (req, res) => {
  try {
    const [earlySettings, lateSettings, cancellationSettings] = await Promise.all([
      getEarlyCheckoutSettings(),
      getLateCheckoutSettings(),
      getCancellationPolicySettings(),
    ]);
    return res.status(200).json({
      // Early checkout (by days)
      feeType: earlySettings.feeType,
      feeValue: earlySettings.feeValue,
      refundDaysMin: earlySettings.refundDaysMin,
      refundDaysMax: earlySettings.refundDaysMax,
      // Late checkout (same day)
      lateCheckout: {
        feeType: lateSettings.feeType,
        feeValue: lateSettings.feeValue,
      },
      // Cancellation policy (for client-initiated cancellation before check-in)
      cancellationPolicy: {
        feeType: cancellationSettings.feeType,
        feeValue: cancellationSettings.feeValue,
      },
    });
  } catch (error) {
    console.error("Error fetching early checkout settings:", error);
    res.status(500).json({ message: "Failed to fetch settings", error: error.message });
  }
};

/**
 * Helper: check if any other reservation overlaps the checkout day (same property).
 * Blocks late checkout if: another reservation checks in on checkout day OR their stay overlaps checkout day.
 */
async function hasOverlappingReservationOnCheckoutDay(propertyId, checkoutDateLocal, excludeReservationId) {
  const startOfDay = new Date(checkoutDateLocal);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(checkoutDateLocal);
  endOfDay.setHours(23, 59, 59, 999);
  // Overlap: other.checkInDate <= endOfDay AND other.checkOutDate > startOfDay
  const other = await Reservation.findOne({
    property: propertyId,
    _id: { $ne: excludeReservationId },
    status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
    checkInDate: { $lte: endOfDay },
    checkOutDate: { $gt: startOfDay },
  }).lean();
  return !!other;
}

/**
 * GET check late checkout availability – property must have no other reservation on checkout day
 */
export const checkLateCheckoutAvailability = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(id)
      .populate("property", "price")
      .lean();
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const clientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    if (req.user.type === "client" && clientId !== req.user.id?.toString?.()) {
      return res.status(403).json({ message: "Forbidden: You can only check your own reservation" });
    }
    const checkoutDateLocal = toLocalDate(reservation.checkOutDate);
    if (!checkoutDateLocal) {
      return res.status(400).json({ message: "Invalid checkout date" });
    }
    const propertyId = reservation.property._id || reservation.property;
    const hasOverlap = await hasOverlappingReservationOnCheckoutDay(propertyId, checkoutDateLocal, id);
    if (hasOverlap) {
      return res.status(200).json({
        isAvailable: false,
        message: "This property has another reservation on your checkout day. Late checkout is not available.",
      });
    }
    return res.status(200).json({
      isAvailable: true,
      message: "Late checkout is available.",
    });
  } catch (error) {
    console.error("Error checking late checkout availability:", error);
    res.status(500).json({
      message: "Failed to check availability",
      error: error.message,
    });
  }
};

/**
 * PATCH request late checkout – update lateCheckOutHours, requestedCheckOutTime and recalc late fee
 * Uses super admin late checkout settings. Checks availability (no other reservation on checkout day).
 */
export const requestLateCheckout = async (req, res) => {
  try {
    const { id } = req.params;
    const { lateCheckOutHours: lateHoursInput, requestedCheckOutTime: timeStr } = req.body;
    let lateHours = Math.max(0, Math.min(24, Number(lateHoursInput) || 0));
    if (timeStr && typeof timeStr === "string" && /^\d{1,2}:\d{2}/.test(timeStr)) {
      const [hours, minutes] = timeStr.split(":").map(Number);
      const totalMinutes = hours * 60 + (minutes || 0);
      const noonMinutes = 12 * 60;
      if (totalMinutes > noonMinutes) {
        lateHours = (totalMinutes - noonMinutes) / 60;
      }
    }
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(id)
      .populate("property", "price insurancePrice")
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const clientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    if (req.user.type === "client" && clientId !== req.user.id?.toString?.()) {
      return res.status(403).json({ message: "Forbidden: You can only modify your own reservation" });
    }
    if (!["Confirmed", "CheckedIn"].includes(reservation.status)) {
      return res.status(400).json({
        message: "Late checkout can only be requested for confirmed or checked-in reservations",
      });
    }
    if (lateHours > 0) {
      const checkoutDateLocal = toLocalDate(reservation.checkOutDate);
      const propertyId = reservation.property._id || reservation.property;
      const hasOverlap = await hasOverlappingReservationOnCheckoutDay(propertyId, checkoutDateLocal, id);
      if (hasOverlap) {
        return res.status(409).json({
          message: "This property has another reservation on your checkout day. Late checkout is not available.",
        });
      }
    }
    const settings = await getLateCheckoutSettings();
    const property = reservation.property._id || reservation.property;
    const effectivePricePerNight =
      reservation.pricing?.numberOfNights > 0
        ? reservation.pricing.subtotal / reservation.pricing.numberOfNights
        : reservation.property?.price || 0;
    const hourlyRate = effectivePricePerNight / 24;
    let lateCheckOutFeeAmount = 0;
    if (lateHours > 0 && (settings.feeValue > 0 || settings.feeType === "fixed")) {
      if (settings.feeType === "percentage") {
        const baseAmount = lateHours * hourlyRate;
        lateCheckOutFeeAmount = (baseAmount * Math.min(100, Math.max(0, settings.feeValue))) / 100;
      } else {
        lateCheckOutFeeAmount = lateHours * Math.max(0, settings.feeValue || 0);
      }
    }
    reservation.lateCheckOutHours = lateHours;
    if (lateHours > 0 && timeStr && /^\d{1,2}:\d{2}/.test(timeStr)) {
      const [hours, minutes] = timeStr.split(":").map(Number);
      const checkoutDate = toLocalDate(reservation.checkOutDate);
      const requestedTime = new Date(checkoutDate);
      requestedTime.setHours(hours, minutes || 0, 0, 0);
      reservation.requestedCheckOutTime = requestedTime;
    } else if (lateHours === 0) {
      reservation.requestedCheckOutTime = undefined;
    }
    reservation.pricing.lateCheckOutFee = lateCheckOutFeeAmount;
    reservation.pricing.totalBeforeTax =
      (reservation.pricing.subtotal || 0) +
      (reservation.pricing.insurancePrice || 0) -
      (reservation.pricing.discountAmount || 0) +
      (reservation.pricing.earlyCheckInFee || 0) +
      lateCheckOutFeeAmount;
    reservation.pricing.totalAmount = reservation.pricing.totalBeforeTax + (reservation.pricing.taxAmount || 0);
    await reservation.save();
    return res.status(200).json({
      message: "Late checkout has been updated.",
      reservation,
    });
  } catch (error) {
    console.error("Error requesting late checkout:", error);
    res.status(500).json({
      message: "Failed to update late checkout",
      error: error.message,
    });
  }
};

/**
 * PATCH request add days – extend stay, send emails to owner and client, set extendedStayRequestedAt for agent visibility
 */
export const requestAddDays = async (req, res) => {
  try {
    const { id } = req.params;
    const { newCheckOutDate: newCheckOutDateStr } = req.body;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const reservation = await Reservation.findById(id)
      .populate("property", "price insurancePrice owner")
      .populate("client", "email fullName firstName lastName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }
    const clientId = (reservation.client?._id ?? reservation.client)?.toString?.();
    if (req.user.type === "client" && clientId !== req.user.id?.toString?.()) {
      return res.status(403).json({ message: "Forbidden: You can only modify your own reservation" });
    }
    if (!["Confirmed", "CheckedIn"].includes(reservation.status)) {
      return res.status(400).json({
        message: "Adding days can only be requested for confirmed or checked-in reservations"
      });
    }
    const newCheckOut = parseDateYMD(newCheckOutDateStr);
    if (!newCheckOut) {
      return res.status(400).json({ message: "Invalid newCheckOutDate. Use YYYY-MM-DD." });
    }
    // Use helper to avoid timezone issues
    const currentCheckOutLocal = toLocalDate(reservation.checkOutDate);
    const newCheckOutLocal = toLocalDate(newCheckOut);
    const checkInLocal = toLocalDate(reservation.checkInDate);
    
    if (newCheckOutLocal.getTime() <= currentCheckOutLocal.getTime()) {
      return res.status(400).json({
        message: "New check-out date must be after your current check-out date to add days"
      });
    }
    const propertyId = reservation.property._id || reservation.property;
    const conflict = await Reservation.checkDateConflict(
      propertyId,
      currentCheckOutLocal,
      newCheckOutLocal,
      reservation._id
    );
    if (conflict) {
      return res.status(409).json({
        message: "This property is already booked on one or more of the requested dates. Please choose different dates."
      });
    }
    const property = await Property.findById(propertyId).populate("owner", "email fullName");
    const originalCheckOut = toLocalDate(reservation.checkOutDate);
    reservation.originalCheckOutDateBeforeExtension = originalCheckOut;
    reservation.extendedStayRequestedAt = new Date();
    reservation.checkOutDate = newCheckOut;
    const numberOfNights = Math.round((newCheckOutLocal - checkInLocal) / (1000 * 60 * 60 * 24));
    const pricePerNight = property?.price || reservation.pricing?.pricePerNight || 0;
    const subtotal = pricePerNight * numberOfNights;
    const insurancePrice = property?.insurancePrice ?? reservation.pricing?.insurancePrice ?? 0;
    reservation.pricing.numberOfNights = numberOfNights;
    reservation.pricing.pricePerNight = pricePerNight;
    reservation.pricing.subtotal = subtotal;
    reservation.pricing.totalBeforeTax = Math.max(0, subtotal + insurancePrice - (reservation.pricing.discountAmount || 0) + (reservation.pricing.earlyCheckInFee || 0) + (reservation.pricing.lateCheckOutFee || 0));
    reservation.pricing.totalAmount = reservation.pricing.totalBeforeTax + (reservation.pricing.taxAmount || 0);
    await reservation.save();

    const clientName = reservation.client?.fullName || [reservation.client?.firstName, reservation.client?.lastName].filter(Boolean).join(" ") || "Guest";
    const propTitle = getDisplayTitle(reservation.property);
    const checkInStr = checkIn.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const newCheckOutStr = newCheckOut.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const originalCheckOutStr = originalCheckOut.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

    const addDaysHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Stay Extended – Reservation ${reservation.reservationNumber}</h2>
        <p><strong>Property:</strong> ${propTitle}</p>
        <p><strong>Guest:</strong> ${clientName}</p>
        <p><strong>Original check-out:</strong> ${originalCheckOutStr}</p>
        <p><strong>New check-out:</strong> ${newCheckOutStr}</p>
        <p><strong>Check-in (unchanged):</strong> ${checkInStr}</p>
        <p><strong>New total:</strong> ${reservation.pricing.totalAmount} ${reservation.pricing.currency}</p>
        <p style="margin-top: 20px; color: #666;">The guest has requested to add additional nights. Please note this for check-in/check-out coordination.</p>
      </div>
    `;

    if (reservation.client?.email) {
      try {
        await sendNotificationEmail({
          to: reservation.client.email,
          subject: `Your stay has been extended – ${reservation.reservationNumber}`,
          html: addDaysHtml
        });
      } catch (e) {
        console.error("Error sending add-days email to client:", e);
      }
    }
    const owner = property?.owner;
    if (owner?.email) {
      try {
        await sendNotificationEmail({
          to: owner.email,
          subject: `Guest extended stay – ${reservation.reservationNumber} – ${propTitle}`,
          html: addDaysHtml
        });
      } catch (e) {
        console.error("Error sending add-days email to property owner:", e);
      }
    }

    return res.status(200).json({
      message: "Additional days have been added. Emails have been sent to you and the property owner.",
      reservation
    });
  } catch (error) {
    console.error("Error requesting add days:", error);
    res.status(500).json({
      message: "Failed to add days",
      error: error.message
    });
  }
};

/**
 * UPDATE RESERVATION
 * Only Admins and Super Admins can update reservations
 * Clients can only update their own pending reservations
 */
export const updateReservation = async (req, res) => {
  try {
    const { id } = req.params;
    const updateData = req.body;

    const reservation = await Reservation.findById(id);
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    // Check permissions (reservation.client may be populated or raw ObjectId)
    if (req.user.type === "client") {
      const reservationClientId = (reservation.client?._id ?? reservation.client)?.toString?.();
      if (reservationClientId && req.user.id && reservationClientId !== req.user.id.toString()) {
        return res.status(403).json({
          message: "Forbidden: You can only update your own reservations"
        });
      }
      if (reservation.status !== "Pending") {
        return res.status(400).json({
          message: "You can only update pending reservations"
        });
      }
      // Clients can only update certain fields
      const allowedFields = ["specialRequests", "numberOfGuests"];
      const clientUpdateData = {};
      allowedFields.forEach(field => {
        if (updateData[field] !== undefined) {
          clientUpdateData[field] = updateData[field];
        }
      });
      Object.assign(reservation, clientUpdateData);
    } else if (req.user.role === "Admin" || req.user.role === "Super_Admin" || req.user.role === "Super Admin") {
      // Admins can update most fields
      const allowedFields = [
        "checkInDate",
        "checkOutDate",
        "numberOfGuests",
        "status",
        "specialRequests",
        "internalNotes",
        "assignedCheckInOutAgent",
        "bookingAgent",
        "bookingSource"
      ];

      allowedFields.forEach(field => {
        if (updateData[field] !== undefined) {
          reservation[field] = updateData[field];
        }
      });

      // Handle nested fields
      if (updateData.payment) {
        Object.assign(reservation.payment, updateData.payment);
      }
    } else {
      return res.status(403).json({
        message: "Forbidden: You do not have permission to update reservations"
      });
    }

    // If dates are updated, check for conflicts and recalculate pricing
    if (updateData.checkInDate || updateData.checkOutDate) {
      const newCheckIn = updateData.checkInDate ? new Date(updateData.checkInDate) : reservation.checkInDate;
      const newCheckOut = updateData.checkOutDate ? new Date(updateData.checkOutDate) : reservation.checkOutDate;

      if (newCheckOut <= newCheckIn) {
        return res.status(400).json({
          message: "Check-out date must be after check-in date"
        });
      }

      // Check for conflicts (excluding current reservation)
      const conflict = await Reservation.checkDateConflict(
        reservation.property.toString(),
        newCheckIn,
        newCheckOut,
        reservation._id
      );

      if (conflict) {
        return res.status(409).json({
          message: "Property is already booked for the selected dates"
        });
      }

      reservation.checkInDate = newCheckIn;
      reservation.checkOutDate = newCheckOut;

      // Recalculate pricing
      const property = await Property.findById(reservation.property);
      const numberOfNights = Math.ceil((newCheckOut - newCheckIn) / (1000 * 60 * 60 * 24));
      const pricePerNight = property.price || 0;
      const subtotal = pricePerNight * numberOfNights;
      const insurancePrice = property.insurancePrice || 0;

      reservation.pricing.numberOfNights = numberOfNights;
      reservation.pricing.pricePerNight = pricePerNight;
      reservation.pricing.subtotal = subtotal;
      reservation.pricing.totalBeforeTax = subtotal + insurancePrice - reservation.pricing.discountAmount;
      reservation.pricing.totalAmount = reservation.pricing.totalBeforeTax + reservation.pricing.taxAmount;
    }

    await reservation.save();

    await reservation.populate([
      { path: "property", select: "title address city propertyType price" },
      { path: "client", select: "email phone" },
      { path: "assignedCheckInOutAgent", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Reservation updated successfully",
      reservation
    });
  } catch (error) {
    console.error("Error updating reservation:", error);
    res.status(500).json({
      message: "Failed to update reservation",
      error: error.message
    });
  }
};

/**
 * CANCEL RESERVATION
 * Clients: must provide reason; cancellation fee applied per policy. Only allowed before check-in (status Confirmed).
 * Admins: can override or cancel without fee.
 */
export const cancelReservation = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason, refundAmount: overrideRefundAmount, cancellationFee: overrideFee } = req.body;

    const reservation = await Reservation.findById(id)
      .populate("property", "price")
      .populate("client", "email fullName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    // Check if reservation can be cancelled (Pending or Confirmed, i.e. not checked in)
    if (!reservation.canBeCancelled) {
      return res.status(400).json({
        message: `Reservation cannot be cancelled. Current status: ${reservation.status}. Cancellation is only allowed before check-in.`
      });
    }

    // Check permissions (reservation.client may be populated or raw ObjectId)
    const isClient = req.user.type === "client";
    if (isClient) {
      const reservationClientId = (reservation.client?._id ?? reservation.client)?.toString?.();
      if (reservationClientId && req.user.id && reservationClientId !== req.user.id.toString()) {
        return res.status(403).json({
          message: "Forbidden: You can only cancel your own reservations"
        });
      }
      // Reason is optional for clients
    } else if (!["Admin", "Super_Admin", "Super Admin"].includes(req.user.role)) {
      return res.status(403).json({
        message: "Forbidden: You do not have permission to cancel reservations"
      });
    }

    const totalAmount = reservation.pricing?.totalAmount ?? 0;
    let cancellationFee = 0;
    let refundAmount = totalAmount;

    if (isClient) {
      // Apply cancellation policy for client-initiated cancellation
      const policy = await getCancellationPolicySettings();
      if (policy.feeType === "percentage") {
        cancellationFee = Math.min(totalAmount, (totalAmount * Math.min(100, Math.max(0, policy.feeValue))) / 100);
      } else {
        cancellationFee = Math.min(totalAmount, Math.max(0, policy.feeValue || 0));
      }
      refundAmount = Math.max(0, totalAmount - cancellationFee);
    } else {
      // Admin override
      if (typeof overrideFee === "number" && overrideFee >= 0) {
        cancellationFee = Math.min(totalAmount, overrideFee);
        refundAmount = Math.max(0, totalAmount - cancellationFee);
      }
      if (typeof overrideRefundAmount === "number" && overrideRefundAmount >= 0) {
        refundAmount = overrideRefundAmount;
        cancellationFee = Math.max(0, totalAmount - refundAmount);
      }
    }

    reservation.status = "Cancelled";
    reservation.payment.status = "Refunded";
    reservation.cancellation = {
      cancelledAt: new Date(),
      cancelledBy: req.user.id,
      cancelledByType: isClient ? "Client" : (req.user.role === "Super_Admin" || req.user.role === "Super Admin" ? "Super_Admin" : "Admin"),
      reason: (reason || "").trim(),
      cancellationFee,
      refundAmount,
      refundProcessed: false
    };

    await reservation.save();

    res.status(200).json({
      message: "Reservation cancelled successfully",
      reservation,
      cancellationFee,
      refundAmount
    });
  } catch (error) {
    console.error("Error cancelling reservation:", error);
    res.status(500).json({
      message: "Failed to cancel reservation",
      error: error.message
    });
  }
};

/**
 * DELETE RESERVATION
 * Only Super Admins can delete reservations
 */
export const deleteReservation = async (req, res) => {
  try {
    const { id } = req.params;

    // Only Super Admin can delete
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({
        message: "Forbidden: Only Super Admin can delete reservations"
      });
    }

    const reservation = await Reservation.findByIdAndDelete(id);
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    res.status(200).json({
      message: "Reservation deleted successfully"
    });
  } catch (error) {
    console.error("Error deleting reservation:", error);
    res.status(500).json({
      message: "Failed to delete reservation",
      error: error.message
    });
  }
};

/**
 * Upload file to Cloudinary helper
 */
const uploadToCloudinary = async (fileBuffer, folder = "reservations/guest-ids", retries = 2) => {
  const uploadOptions = {
    resource_type: "image",
    folder: folder,
  };

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await new Promise((resolve, reject) => {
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
      });
    } catch (error) {
      if (attempt === retries) {
        throw new Error(`Upload failed after ${retries + 1} attempts: ${error.message || 'Unknown error'}`);
      }
      await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
      console.log(`Retrying upload (attempt ${attempt + 2}/${retries + 1})...`);
    }
  }
};

/**
 * CHECK IN RESERVATION
 * Only Check-In/Check-Out Agents and Admins can perform check-in
 */
export const checkInReservation = async (req, res) => {
  try {
    const { id } = req.params;

    // Debug: log what we received (Multer must run before this; body is populated by Multer for multipart)
    const bodyKeys = req.body ? Object.keys(req.body) : [];
    const filesCount = req.files ? req.files.length : 0;
    const fileFieldnames = (req.files || []).map((f) => f.fieldname);
    console.log("[check-in] req.body keys:", bodyKeys.length ? bodyKeys : "(empty)");
    console.log("[check-in] req.files count:", filesCount, "fieldnames:", fileFieldnames);

    let notes = "";
    let photos = [];
    let guests = [];
    let criteriaConfirmed = [];

    const body = req.body || {};
    notes = body.notes || "";
    photos = Array.isArray(body.photos) ? body.photos : [];

    // Parse guests from multiple possible formats (flat FormData keys like "guests[0][name]" or JSON string)
    const parseGuests = () => {
      if (body.guests && Array.isArray(body.guests)) {
        return body.guests.filter(g => g && g.name && String(g.name).trim()).map(g => ({
          name: String(g.name).trim(),
          idFrontPhoto: g.idFrontPhoto || null,
          idBackPhoto: g.idBackPhoto || null
        }));
      }
      if (body.guestsJson && typeof body.guestsJson === "string") {
        try {
          const parsed = JSON.parse(body.guestsJson);
          if (Array.isArray(parsed)) {
            return parsed.filter(g => g && g.name && String(g.name).trim()).map(g => ({
              name: String(g.name).trim(),
              idFrontPhoto: g.idFrontPhoto || null,
              idBackPhoto: g.idBackPhoto || null
            }));
          }
        } catch (_) {}
      }
      const guestMap = {};
      for (const key of Object.keys(body)) {
        if (typeof key !== "string") continue;
        const nameMatch = key.match(/guests\[(\d+)\]\[name\]/);
        if (nameMatch) {
          const idx = parseInt(nameMatch[1]);
          const name = (body[key] || "").trim();
          if (name) {
            if (!guestMap[idx]) guestMap[idx] = { name: "", idFrontPhoto: null, idBackPhoto: null };
            guestMap[idx].name = name;
          }
        }
      }
      if (body.guests && typeof body.guests === "object" && !Array.isArray(body.guests)) {
        for (const idx of Object.keys(body.guests)) {
          const g = body.guests[idx];
          if (g && g.name) {
            const i = parseInt(idx);
            if (!guestMap[i]) guestMap[i] = { name: "", idFrontPhoto: null, idBackPhoto: null };
            guestMap[i].name = String(g.name).trim();
          }
        }
      }
      return Object.keys(guestMap).map(Number).sort((a, b) => a - b).map(k => guestMap[k]).filter(g => g && g.name);
    };
    guests = parseGuests();

    // Parse criteriaConfirmed (agent confirms each criterion exists at check-in)
    if (body.criteriaConfirmed) {
      try {
        const parsed = typeof body.criteriaConfirmed === "string" ? JSON.parse(body.criteriaConfirmed) : body.criteriaConfirmed;
        if (Array.isArray(parsed)) {
          criteriaConfirmed = parsed.filter(c => c && (c.criterionName || c.criterionNameAr)).map(c => ({
            criterionName: c.criterionName || c.name?.en || "",
            criterionNameAr: c.criterionNameAr || c.name?.ar || "",
            category: c.category || c.category?.en || "",
            quantifiable: c.quantifiable === true,
            quantity: c.quantifiable && c.quantity != null ? Math.max(1, parseInt(c.quantity, 10) || 1) : undefined,
            present: c.present !== false
          }));
        }
      } catch (_) {}
    }

    // If no guests parsed from body but we have files, build guest list from file fieldnames so we at least save names from body
    if (guests.length === 0 && req.files && req.files.length > 0) {
      const indicesFromFiles = new Set();
      for (const f of req.files) {
        const m = (f.fieldname || "").match(/guests\[(\d+)\]/);
        if (m) indicesFromFiles.add(parseInt(m[1]));
      }
      for (const idx of [...indicesFromFiles].sort((a, b) => a - b)) {
        const name = (body[`guests[${idx}][name]`] || "").trim();
        if (name) guests.push({ name, idFrontPhoto: null, idBackPhoto: null });
      }
    }
    console.log("[check-in] after parseGuests, guests.length:", guests.length, "guests:", guests.length ? guests.map((g) => g.name) : []);

    // If we have files, attach them to guests by index and upload to Cloudinary
    if (req.files && req.files.length > 0 && guests.length > 0) {
      const filesByGuest = {};
      for (const file of req.files) {
        const fieldMatch = (file.fieldname || "").match(/guests\[(\d+)\]\[(idFrontPhoto|idBackPhoto)\]/);
        if (fieldMatch) {
          const idx = parseInt(fieldMatch[1]);
          const photoType = fieldMatch[2];
          if (!filesByGuest[idx]) filesByGuest[idx] = {};
          filesByGuest[idx][photoType] = file;
        }
      }
      const updatedGuests = [];
      for (let idx = 0; idx < guests.length; idx++) {
        const g = guests[idx];
        const guestInfo = { name: g.name, idFrontPhoto: g.idFrontPhoto || null, idBackPhoto: g.idBackPhoto || null };
        const files = filesByGuest[idx];
        if (files) {
          const frontBuf = files.idFrontPhoto?.buffer ?? (Buffer.isBuffer(files.idFrontPhoto) ? files.idFrontPhoto : null);
          if (frontBuf && frontBuf.length > 0) {
            try {
              const up = await uploadToCloudinary(frontBuf, `reservations/${id}/guests/${idx}/id-front`, 2);
              guestInfo.idFrontPhoto = up?.secure_url || null;
            } catch (e) {
              console.error(`ID front upload failed guest ${idx}:`, e.message);
            }
          }
          const backBuf = files.idBackPhoto?.buffer ?? (Buffer.isBuffer(files.idBackPhoto) ? files.idBackPhoto : null);
          if (backBuf && backBuf.length > 0) {
            try {
              const up = await uploadToCloudinary(backBuf, `reservations/${id}/guests/${idx}/id-back`, 2);
              guestInfo.idBackPhoto = up?.secure_url || null;
            } catch (e) {
              console.error(`ID back upload failed guest ${idx}:`, e.message);
            }
          }
        }
        updatedGuests.push(guestInfo);
      }
      guests = updatedGuests;
      console.log("[check-in] after file processing, guests.length:", guests.length);
    }

    let reservation = await Reservation.findById(id);
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    if (reservation.status !== "Confirmed" && reservation.status !== "Pending") {
      return res.status(400).json({
        message: `Reservation must be confirmed or pending before check-in. Current status: ${reservation.status}`
      });
    }

    // Check permissions
    const userRole = req.user.role;
    const isCheckInOutAgent = userRole === "Check-In/Check-Out Agent";
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";

    if (!isCheckInOutAgent && !isAdmin) {
      return res.status(403).json({
        message: "Forbidden: Only Check-In/Check-Out Agents and Admins can perform check-in"
      });
    }

    // Filter and normalize guests - must be plain objects for Mongoose subdocs
    const validGuests = (guests || []).filter(guest => guest && guest.name && String(guest.name).trim()).map(g => {
      const obj = { name: String(g.name).trim() };
      obj.idFrontPhoto = g.idFrontPhoto && typeof g.idFrontPhoto === "string" ? g.idFrontPhoto : null;
      obj.idBackPhoto = g.idBackPhoto && typeof g.idBackPhoto === "string" ? g.idBackPhoto : null;
      return obj;
    });

    // Build checkIn object - use plain objects so Mongoose persists nested arrays
    const checkInData = {
      checkedInAt: new Date(),
      checkedInBy: req.user.id,
      notes: notes || "",
      photos: Array.isArray(photos) ? [...photos] : [],
      guests: validGuests.map((g) => ({ name: g.name, idFrontPhoto: g.idFrontPhoto || null, idBackPhoto: g.idBackPhoto || null })),
      criteriaConfirmed: Array.isArray(criteriaConfirmed) ? criteriaConfirmed : []
    };
    console.log("[check-in] saving validGuests.length:", validGuests.length, "checkIn.guests:", checkInData.guests.length);

    // Persist using findByIdAndUpdate so nested checkIn.guests and checkIn.photos are stored reliably
    const savedReservation = await Reservation.findByIdAndUpdate(
      id,
      {
        $set: {
          status: "CheckedIn",
          "checkIn.checkedInAt": checkInData.checkedInAt,
          "checkIn.checkedInBy": checkInData.checkedInBy,
          "checkIn.notes": checkInData.notes,
          "checkIn.photos": checkInData.photos,
          "checkIn.guests": checkInData.guests,
          "checkIn.criteriaConfirmed": checkInData.criteriaConfirmed
        }
      },
      { new: true, runValidators: true }
    );
    if (!savedReservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    await savedReservation.populate([
      { path: "property", select: "title address city owner", populate: { path: "owner", select: "email fullName" } },
      { path: "client", select: "email phone fullName firstName lastName" },
      { path: "checkIn.checkedInBy", select: "fullName email" }
    ]);

    // Send check-in confirmation emails to client and property owner (no inspector, wifi, or passcode)
    try {
      const property = savedReservation.property;
      const client = savedReservation.client;
      const clientName = client?.fullName || [client?.firstName, client?.lastName].filter(Boolean).join(" ") || "Valued Guest";

      const checkInFormatted = savedReservation.checkIn?.checkedInAt
        ? new Date(savedReservation.checkIn.checkedInAt).toLocaleDateString("en-US", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit"
          })
        : "Just now";

      const checkInDateFormatted = new Date(savedReservation.checkInDate).toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
      });
      const checkOutDateFormatted = new Date(savedReservation.checkOutDate).toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric"
      });

      const locationStrCheckIn = property ? [getDisplayAddress(property), getDisplayCity(property), getDisplayCountry(property)].filter(Boolean).join(", ") : "";
      const location = locationStrCheckIn || "Property location";
      const propTitleCheckIn = property ? getDisplayTitle(property) : "N/A";

      const checkInDetailsHtml = `
        <div style="background-color: white; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #4CAF50;">
          <h3 style="margin-top: 0; color: #333;">Check-In Details</h3>
          <p style="margin: 10px 0;"><strong>Reservation Number:</strong> <span style="color: #4CAF50; font-weight: bold;">${savedReservation.reservationNumber}</span></p>
          <p style="margin: 10px 0;"><strong>Property:</strong> ${propTitleCheckIn}</p>
          <p style="margin: 10px 0;"><strong>Checked in at:</strong> ${checkInFormatted}</p>
          <p style="margin: 10px 0;"><strong>Stay period:</strong> ${checkInDateFormatted} – ${checkOutDateFormatted}</p>
          <p style="margin: 10px 0;"><strong>Number of Guests:</strong> ${savedReservation.numberOfGuests}</p>
        </div>

        <div style="background-color: #e3f2fd; border-left: 4px solid #2196F3; padding: 15px; margin: 20px 0; border-radius: 4px;">
          <h3 style="margin: 0 0 10px 0; color: #1976d2;">📍 Property Location</h3>
          <p style="margin: 0; font-size: 16px; color: #333;">${location}</p>
        </div>
      `;

      if (client?.email) {
        await sendNotificationEmail({
          to: client.email,
          subject: `Check-In Completed - ${savedReservation.reservationNumber}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <div style="background-color: #4CAF50; color: white; padding: 20px; border-radius: 5px 5px 0 0;">
                <h2 style="margin: 0;">Check-In Completed!</h2>
              </div>
              <div style="background-color: #f9f9f9; padding: 20px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 5px 5px;">
                <p>Dear ${clientName},</p>
                <p>You have successfully checked in. We hope you enjoy your stay!</p>
                ${checkInDetailsHtml}
                <p>WiFi and access details are available at the property. Enjoy your stay!</p>
                <p style="margin-top: 30px;">Best regards,<br><strong>Host Global Team</strong></p>
              </div>
            </div>
          `
        });
        console.log(`✅ Check-in confirmation email sent to client ${client.email}`);
      }

      const owner = property?.owner;
      if (owner?.email) {
        await sendNotificationEmail({
          to: owner.email,
          subject: `Guest Checked In - ${savedReservation.reservationNumber} - ${propTitleCheckIn}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <div style="background-color: #2196F3; color: white; padding: 20px; border-radius: 5px 5px 0 0;">
                <h2 style="margin: 0;">Guest Checked In</h2>
              </div>
              <div style="background-color: #f9f9f9; padding: 20px; border: 1px solid #ddd; border-top: none; border-radius: 0 0 5px 5px;">
                <p>Dear ${owner.fullName || "Property Owner"},</p>
                <p>Your guest has successfully checked in to your property.</p>
                ${checkInDetailsHtml}
                <p style="margin-top: 30px;">Best regards,<br><strong>Host Global Team</strong></p>
              </div>
            </div>
          `
        });
        console.log(`✅ Check-in notification email sent to property owner ${owner.email}`);
      }
    } catch (emailError) {
      console.error("Error sending check-in confirmation email:", emailError);
    }

    res.status(200).json({
      message: "Check-in completed successfully",
      reservation: savedReservation
    });
  } catch (error) {
    console.error("Error checking in reservation:", error);
    res.status(500).json({
      message: "Failed to check in reservation",
      error: error.message
    });
  }
};

/**
 * CHECK OUT RESERVATION
 * Only Check-In/Check-Out Agents and Admins can perform check-out
 */
export const checkOutReservation = async (req, res) => {
  try {
    const { id } = req.params;
    const { notes, photos, damagedItems: damagedItemsRaw, criteriaConfirmed: criteriaConfirmedRaw } = req.body;

    const reservation = await Reservation.findById(id)
      .populate("property", "title address city criteria")
      .populate("client", "email phone fullName firstName lastName");
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    if (reservation.status !== "CheckedIn") {
      return res.status(400).json({
        message: `Reservation must be checked in before check-out. Current status: ${reservation.status}`
      });
    }

    // Check permissions
    const userRole = req.user.role;
    const isCheckInOutAgent = userRole === "Check-In/Check-Out Agent";
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";

    if (!isCheckInOutAgent && !isAdmin) {
      return res.status(403).json({
        message: "Forbidden: Only Check-In/Check-Out Agents and Admins can perform check-out"
      });
    }

    // Parse criteria confirmed at check-out
    let criteriaConfirmed = [];
    let missingItems = [];
    let damagedItemsFromCriteria = []; // Items marked as "damaged" (cost in 2-4 days)
    let insuranceDeduction = 0;

    if (criteriaConfirmedRaw) {
      try {
        const parsed = typeof criteriaConfirmedRaw === "string" ? JSON.parse(criteriaConfirmedRaw) : criteriaConfirmedRaw;
        if (Array.isArray(parsed)) {
          criteriaConfirmed = parsed.filter(c => c && (c.criterionName || c.criterionNameAr)).map(c => ({
            criterionName: c.criterionName || c.name?.en || "",
            criterionNameAr: c.criterionNameAr || c.name?.ar || "",
            category: c.category || c.category?.en || "",
            quantifiable: c.quantifiable === true,
            quantity: c.quantifiable && c.quantity != null ? Math.max(0, parseInt(c.quantity, 10) || 0) : undefined,
            present: c.present !== false,
            absentType: c.absentType === "damaged" ? "damaged" : "missing" // "missing" = deduct now, "damaged" = cost in 2-4 days
          }));

          const allCriteria = await Criteria.find({ isActive: true }).lean();
          const criteriaByName = {};
          for (const c of allCriteria) {
            const nameEn = (c.name?.en || "").trim().toLowerCase();
            const nameAr = (c.name?.ar || "").trim();
            if (nameEn) criteriaByName[nameEn] = c;
            if (nameAr) criteriaByName[nameAr] = c;
          }

          const checkInCriteria = reservation.checkIn?.criteriaConfirmed || [];
          for (const c of criteriaConfirmed) {
            const nameEn = (c.criterionName || "").trim().toLowerCase();
            const nameAr = (c.criterionNameAr || "").trim();
            const matched = criteriaByName[nameEn] || criteriaByName[nameAr];
            const clientPricePerUnit = matched?.clientPrice || 0;
            const isDamaged = c.absentType === "damaged";
            const itemName = c.criterionName || c.criterionNameAr || "Item";

            if (c.quantifiable) {
              const checkInItem = checkInCriteria.find(ci =>
                ((ci.criterionName || "").trim().toLowerCase() === nameEn) ||
                ((ci.criterionNameAr || "").trim() === nameAr)
              );
              const qtyAtCheckIn = checkInItem?.quantity ?? c.quantity ?? 1;
              const qtyAtCheckOut = c.quantity ?? 0;
              const missingQty = Math.max(0, qtyAtCheckIn - qtyAtCheckOut);
              if (missingQty > 0) {
                if (isDamaged) {
                  damagedItemsFromCriteria.push({ name: itemName, nameAr: c.criterionNameAr || "", description: `${missingQty} piece(s)` });
                } else {
                  const itemDeduction = missingQty * clientPricePerUnit;
                  missingItems.push({
                    name: itemName,
                    nameAr: c.criterionNameAr || "",
                    category: c.category || "",
                    quantity: missingQty,
                    clientPrice: itemDeduction
                  });
                  if (clientPricePerUnit > 0) insuranceDeduction += itemDeduction;
                }
              }
            } else if (c.present === false) {
              if (isDamaged) {
                damagedItemsFromCriteria.push({ name: itemName, nameAr: c.criterionNameAr || "", description: "" });
              } else {
                missingItems.push({
                  name: itemName,
                  nameAr: c.criterionNameAr || "",
                  category: c.category || "",
                  quantity: 1,
                  clientPrice: clientPricePerUnit
                });
                if (clientPricePerUnit > 0) insuranceDeduction += clientPricePerUnit;
              }
            }
          }
        }
      } catch (_) {}
    }

    const insuranceAmount = reservation.pricing?.insurancePrice || reservation.property?.insurancePrice || 0;
    const actualDeduction = Math.min(insuranceDeduction, insuranceAmount);

    // Parse damaged items: from manual input + from criteria marked as "damaged"
    let damagedItems = [];
    if (damagedItemsRaw != null) {
      try {
        const parsed = typeof damagedItemsRaw === "string" ? JSON.parse(damagedItemsRaw) : damagedItemsRaw;
        const arr = Array.isArray(parsed) ? parsed : (parsed && parsed.items ? parsed.items : []);
        damagedItems = arr.filter(d => d && ((typeof d.name === "string" && d.name) || d.name?.en)).map(d => ({
          name: (typeof d.name === "string" ? d.name : d.name?.en) || "",
          nameAr: (typeof d.nameAr === "string" ? d.nameAr : d.name?.ar) || "",
          description: String(d.description || "")
        }));
      } catch (_) {}
    }
    damagedItems = [...damagedItems, ...damagedItemsFromCriteria];

    // Update reservation
    reservation.status = "CheckedOut";
    reservation.checkOut = {
      checkedOutAt: new Date(),
      checkedOutBy: req.user.id,
      notes: notes || "",
      photos: Array.isArray(photos) ? photos : [],
      damagedItems,
      criteriaConfirmed,
      missingItems,
      insuranceDeduction: actualDeduction
    };

    await reservation.save();

    await reservation.populate([
      { path: "property", select: "title address city owner", populate: { path: "owner", select: "email fullName" } },
      { path: "client", select: "email phone fullName firstName lastName" },
      { path: "checkOut.checkedOutBy", select: "fullName email" }
    ]);

    const currency = reservation.pricing?.currency || "EGP";
    const formatAmount = (amt) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 0 }).format(amt || 0);
    const clientName = reservation.client?.fullName || [reservation.client?.firstName, reservation.client?.lastName].filter(Boolean).join(" ") || "Valued Guest";
    const contactEmail = process.env.CONTACT_EMAIL || process.env.SUPER_ADMIN_EMAIL || "support@hostglobal.com";
    const supportPhone = process.env.SUPPORT_PHONE || "";
    const contactInfo = supportPhone
      ? `Please contact us via email at <a href="mailto:${contactEmail}">${contactEmail}</a> or by phone at ${supportPhone}.`
      : `Please contact us via email at <a href="mailto:${contactEmail}">${contactEmail}</a>.`;

    // Send checkout emails to client - use SAVED reservation data as source of truth
    try {
      const savedMissingItems = reservation.checkOut?.missingItems || [];
      const savedDamagedItems = reservation.checkOut?.damagedItems || [];
      const savedDeduction = reservation.checkOut?.insuranceDeduction ?? actualDeduction;

      const hasMissing = savedMissingItems.length > 0;
      const hasDamaged = savedDamagedItems.length > 0;
      const damagedListHtml = savedDamagedItems.map(d =>
        `<li><strong>${(typeof d.name === "string" ? d.name : d.name?.en) || ""}</strong>${d.description ? ` - ${d.description}` : ""}</li>`
      ).join("");
      const missingListHtml = savedMissingItems.map(m =>
        m.quantity > 1
          ? `<li>${m.name} (${m.quantity} pcs) - ${formatAmount(m.clientPrice)}</li>`
          : `<li>${m.name} - ${formatAmount(m.clientPrice)}</li>`
      ).join("");
      const amountReturned = Math.max(0, insuranceAmount - savedDeduction);

      // Admin: notify if missing or damaged items
      const superAdminEmail = process.env.SUPER_ADMIN_EMAIL;
      if (superAdminEmail && (hasMissing || hasDamaged)) {
        const adminSubject = hasMissing && hasDamaged
          ? `[Host Global] Missing & Damaged Items - ${reservation.reservationNumber}`
          : hasMissing
            ? `[Host Global] Insurance Deduction - ${reservation.reservationNumber} - Missing Items`
            : `[Host Global] Damaged Items - ${reservation.reservationNumber}`;
        let adminBody = `
          <div style="font-family: Arial, sans-serif; max-width: 600px;">
            <h2 style="color: ${hasMissing ? "#d32f2f" : "#ed6c02"};">Check-out Report</h2>
            <p>Reservation <strong>${reservation.reservationNumber}</strong></p>
            <div style="background: #f5f5f5; padding: 15px; border-radius: 5px; margin: 15px 0;">
              <p><strong>Property:</strong> ${getDisplayTitle(reservation.property)}</p>
              <p><strong>Client:</strong> ${clientName}</p>
            </div>`;
        if (hasMissing) {
          adminBody += `<h3>Missing items (to replace):</h3><ul>${missingListHtml}</ul><p><strong>Total deduction from insurance:</strong> ${formatAmount(savedDeduction)}</p>`;
        }
        if (hasDamaged) {
          adminBody += `<h3>Damaged items (total deducted amount to be sent to client in 2-4 working days):</h3><ul>${damagedListHtml}</ul>`;
        }
        adminBody += `</div>`;
        await sendNotificationEmail({ to: superAdminEmail, subject: adminSubject, html: adminBody });
      }

      // Client email: build content based on what we have (missing, damaged, or both)
      if (reservation.client?.email) {
        if (hasMissing || hasDamaged) {
          // One email covering missing items, damaged items, or both
          const subject = hasMissing && hasDamaged
            ? `Check-out Notice - Missing & Damaged Items - Reservation ${reservation.reservationNumber}`
            : hasMissing
              ? `Insurance Deduction - Reservation ${reservation.reservationNumber}`
              : `Damaged Items Notice - Reservation ${reservation.reservationNumber}`;

          let sections = "";
          if (hasMissing) {
            sections += `
                <h3>Missing items (to replace):</h3>
                <ul>${missingListHtml}</ul>`;
          }
          if (hasDamaged) {
            sections += `
                <h3>Damaged items:</h3>
                <ul>${damagedListHtml}</ul>`;
          }

          let insuranceBox = "";
          if (hasMissing) {
            insuranceBox = `
                  <h4 style="margin-top: 0;">Insurance Details</h4>
                  <p><strong>Total insurance amount:</strong> ${formatAmount(insuranceAmount)}</p>
                  <p><strong>Amount deducted (missing items):</strong> ${formatAmount(savedDeduction)}</p>`;
            // Do NOT show "Amount to be returned" when there are damaged items – their cost will be deducted later
            if (!hasDamaged) {
              insuranceBox += `
                  <p><strong>Amount to be returned:</strong> ${formatAmount(amountReturned)}</p>
                  <p>This amount will be reversed to your account within <strong>10 to 14 business days</strong>.</p>`;
            }
          }
          if (hasDamaged) {
            insuranceBox += hasMissing
              ? `<p style="margin-top: 12px;"><strong>An email with the full deduction cost for the damaged items listed above will be sent to you within 2 to 4 working days.</strong> The final amount to be returned will be communicated in that email (damaged item costs will be deducted as well).</p>`
              : `<p><strong>The cost of the damaged items listed above will be sent to you within 2 to 4 working days.</strong></p>`;
          }

          await sendNotificationEmail({
            to: reservation.client.email,
            subject,
            html: `
              <div style="font-family: Arial, sans-serif; max-width: 600px;">
                <h2 style="color: #333;">${hasMissing && hasDamaged ? "Check-out Notice – Missing & Damaged Items" : hasMissing ? "Insurance Deduction Notice" : "Damaged Items Notice"}</h2>
                <p>Dear ${clientName},</p>
                <p>Following the check-out inspection of your stay at <strong>${getDisplayTitle(reservation.property)}</strong>:</p>
                ${sections}
                <div style="background: #fff3e0; padding: 15px; border-radius: 5px; margin: 15px 0;">
                  ${insuranceBox}
                </div>
                <p>If you believe this is a mistake, ${contactInfo}</p>
              </div>
            `
          });
        } else {
          // No missing, no damaged – normal checkout
          if (insuranceAmount > 0) {
            await sendNotificationEmail({
              to: reservation.client.email,
              subject: `Check-out Complete - Insurance Refund - Reservation ${reservation.reservationNumber}`,
              html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px;">
                  <h2 style="color: #2e7d32;">Check-out Complete – Thank You!</h2>
                  <p>Dear ${clientName},</p>
                  <p>Your stay at <strong>${getDisplayTitle(reservation.property)}</strong> has been completed successfully. No issues were found during the check-out inspection.</p>
                  <div style="background: #e8f5e9; padding: 15px; border-radius: 5px; margin: 15px 0;">
                    <p><strong>Your full insurance amount of ${formatAmount(insuranceAmount)} will be reversed to your account within 10 to 14 business days.</strong></p>
                  </div>
                  <p>Thank you for choosing Host Global. We hope to see you again soon.</p>
                  <p style="color: #666; font-size: 12px; margin-top: 20px;">If you have any questions, ${contactInfo}</p>
                </div>
              `
            });
          }
        }
      }
    } catch (emailErr) {
      console.error("Error sending checkout emails:", emailErr);
    }

    res.status(200).json({
      message: "Check-out completed successfully",
      reservation
    });
  } catch (error) {
    console.error("Error checking out reservation:", error);
    res.status(500).json({
      message: "Failed to check out reservation",
      error: error.message
    });
  }
};

/**
 * GET HOUSEKEEPING TASKS
 * Returns only reservations whose checkout DATE is today (server local date).
 * - Pending: status CheckedIn, checkout date today (guest has not checked out yet; show as pending)
 * - Available: status CheckedOut, checkout date today (guest checked out; ready / in progress / completed)
 * Only accessible by Housekeeping role, Admin, and Super Admin
 */
export const getHousekeepingTasks = async (req, res) => {
  try {
    // Check permissions
    const userRole = req.user.role;
    const isHousekeeping = userRole === "Housekeeping";
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";

    if (!isHousekeeping && !isAdmin) {
      return res.status(403).json({
        message: "Forbidden: Only Housekeeping staff, Admins, and Super Admins can view housekeeping tasks"
      });
    }

    // Today in server local calendar (start and end of day)
    const todayStart = toLocalDate(new Date());
    if (!todayStart) {
      return res.status(500).json({ message: "Invalid date" });
    }
    const todayEnd = new Date(todayStart);
    todayEnd.setDate(todayEnd.getDate() + 1);

    // Reservations with checkOutDate = today OR overdue (checkOutDate before today).
    // CheckedIn = pending checkout. CheckedOut = available for cleaning. Frontend shows "Overdue" badge when checkOutDate < today.
    const query = {
      status: { $in: ["CheckedIn", "CheckedOut"] },
      checkOutDate: { $lt: todayEnd },
    };

    const reservations = await Reservation.find(query)
      .populate({
        path: "property",
        select: "title address googleMapLink assignedInspector",
        populate: {
          path: "assignedInspector",
          select: "fullName phone companyNumber relevantPhoneNumbers"
        }
      })
      .populate("client", "email phone fullName")
      .populate("checkIn.checkedInBy", "fullName email phone")
      .populate("checkOut.checkedOutBy", "fullName email phone")
      .populate("housekeeping.startedBy", "fullName email")
      .populate("housekeeping.completedBy", "fullName email")
      .sort({ status: 1, checkOutDate: 1 });

    res.status(200).json({
      message: "Housekeeping tasks retrieved successfully",
      tasks: reservations,
      count: reservations.length
    });
  } catch (error) {
    console.error("Error fetching housekeeping tasks:", error);
    res.status(500).json({
      message: "Failed to fetch housekeeping tasks",
      error: error.message
    });
  }
};

/**
 * START HOUSEKEEPING
 * Housekeeping staff can start cleaning a property by uploading before photos
 */
export const startHousekeeping = async (req, res) => {
  try {
    const { id } = req.params;
    const files = req.files;
    const { notes } = req.body;

    // Check permissions
    const userRole = req.user.role;
    const isHousekeeping = userRole === "Housekeeping";
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";

    if (!isHousekeeping && !isAdmin) {
      return res.status(403).json({
        message: "Forbidden: Only Housekeeping staff, Admins, and Super Admins can start housekeeping tasks"
      });
    }

    const reservation = await Reservation.findById(id);
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    if (reservation.status !== "CheckedOut") {
      return res.status(400).json({
        message: `Reservation must be checked out before starting housekeeping. Current status: ${reservation.status}`
      });
    }

    // Multer puts files in req.files (array). If request was not multipart/form-data, req.files may be undefined.
    const fileList = Array.isArray(files) ? files : (files ? Object.values(files).flat() : []);
    const beforePhotoFiles = fileList.filter(
      (f) => f && (f.fieldname === "beforePhotos" || f.fieldname === "beforePhoto")
    );
    if (beforePhotoFiles.length === 0) {
      return res.status(400).json({
        message: "At least one before-cleaning photo is required. Send the request as multipart/form-data with field 'beforePhotos'."
      });
    }

    if (!reservation.housekeeping) {
      reservation.housekeeping = {};
    }

    const beforePhotos = [];
    for (const file of beforePhotoFiles) {
      try {
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `reservations/${reservation._id}/housekeeping/before`
        );
        if (uploaded?.secure_url) {
          beforePhotos.push(uploaded.secure_url);
        }
      } catch (uploadError) {
        console.error(`Error uploading before photo:`, uploadError);
      }
    }
    if (beforePhotos.length === 0) {
      return res.status(400).json({
        message: "Failed to upload before photos. Please try again."
      });
    }

    // Update housekeeping status
    reservation.housekeeping.status = "InProgress";
    reservation.housekeeping.startedAt = new Date();
    reservation.housekeeping.startedBy = req.user.id;
    reservation.housekeeping.beforePhotos = [
      ...(reservation.housekeeping.beforePhotos || []),
      ...beforePhotos
    ];
    if (notes) {
      reservation.housekeeping.notes = notes;
    }

    await reservation.save();

    await reservation.populate([
      { path: "property", select: "title address googleMapLink assignedInspector" },
      { path: "housekeeping.startedBy", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Housekeeping started successfully",
      reservation
    });
  } catch (error) {
    console.error("Error starting housekeeping:", error);
    res.status(500).json({
      message: "Failed to start housekeeping",
      error: error.message
    });
  }
};

/**
 * COMPLETE HOUSEKEEPING
 * Housekeeping staff can complete cleaning by uploading after photos
 */
export const completeHousekeeping = async (req, res) => {
  try {
    const { id } = req.params;
    const files = req.files;
    const { notes } = req.body;

    // Check permissions
    const userRole = req.user.role;
    const isHousekeeping = userRole === "Housekeeping";
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";

    if (!isHousekeeping && !isAdmin) {
      return res.status(403).json({
        message: "Forbidden: Only Housekeeping staff, Admins, and Super Admins can complete housekeeping tasks"
      });
    }

    const reservation = await Reservation.findById(id);
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    if (reservation.status !== "CheckedOut") {
      return res.status(400).json({
        message: `Reservation must be checked out. Current status: ${reservation.status}`
      });
    }

    if (!reservation.housekeeping || reservation.housekeeping.status !== "InProgress") {
      return res.status(400).json({
        message: `Housekeeping must be in progress before completing. Current status: ${reservation.housekeeping?.status || "Pending"}`
      });
    }

    const fileList = Array.isArray(files) ? files : (files ? Object.values(files).flat() : []);
    const afterPhotoFiles = fileList.filter(
      (f) => f && (f.fieldname === "afterPhotos" || f.fieldname === "afterPhoto")
    );
    if (afterPhotoFiles.length === 0) {
      return res.status(400).json({
        message: "At least one after-cleaning photo is required. Send the request as multipart/form-data with field 'afterPhotos'."
      });
    }

    const afterPhotos = [];
    for (const file of afterPhotoFiles) {
      try {
        const uploaded = await uploadToCloudinary(
          file.buffer,
          `reservations/${reservation._id}/housekeeping/after`
        );
        if (uploaded?.secure_url) {
          afterPhotos.push(uploaded.secure_url);
        }
      } catch (uploadError) {
        console.error(`Error uploading after photo:`, uploadError);
      }
    }
    if (afterPhotos.length === 0) {
      return res.status(400).json({
        message: "Failed to upload after photos. Please try again."
      });
    }

    const completedAt = new Date();
    reservation.housekeeping.status = "Completed";
    reservation.housekeeping.completedAt = completedAt;
    reservation.housekeeping.completedBy = req.user.id;
    reservation.housekeeping.afterPhotos = [
      ...(reservation.housekeeping.afterPhotos || []),
      ...afterPhotos
    ];
    if (notes) {
      reservation.housekeeping.notes = notes;
    }

    // Calculate cleaning duration (minutes) for reporting
    if (reservation.housekeeping.startedAt) {
      reservation.housekeeping.cleaningDurationMinutes = Math.round(
        (completedAt - new Date(reservation.housekeeping.startedAt)) / 60000
      );
    }

    await reservation.save();

    await reservation.populate([
      { path: "property", select: "title address googleMapLink assignedInspector" },
      { path: "housekeeping.startedBy", select: "fullName email" },
      { path: "housekeeping.completedBy", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Housekeeping completed successfully",
      reservation
    });
  } catch (error) {
    console.error("Error completing housekeeping:", error);
    res.status(500).json({
      message: "Failed to complete housekeeping",
      error: error.message
    });
  }
};

/**
 * UPDATE PAYMENT STATUS
 * Only Admins and Super Admins can update payment status
 */
export const updatePaymentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { paymentStatus, amountPaid, method, transactionId, notes } = req.body;

    // Check permissions
    if (req.user.role !== "Admin" && req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({
        message: "Forbidden: Only Admins can update payment status"
      });
    }

    const reservation = await Reservation.findById(id);
    if (!reservation) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    // Update payment
    if (paymentStatus) reservation.payment.status = paymentStatus;
    if (amountPaid !== undefined) reservation.payment.amountPaid = amountPaid;
    if (method) reservation.payment.method = method;
    if (transactionId) reservation.payment.transactionId = transactionId;
    if (notes) reservation.payment.notes = notes;

    if (paymentStatus === "Paid" && amountPaid >= reservation.pricing.totalAmount) {
      reservation.payment.paidAt = new Date();
      // Auto-confirm if fully paid
      if (reservation.status === "Pending") {
        reservation.status = "Confirmed";
      }
    }

    await reservation.save();

    res.status(200).json({
      message: "Payment status updated successfully",
      reservation
    });
  } catch (error) {
    console.error("Error updating payment status:", error);
    res.status(500).json({
      message: "Failed to update payment status",
      error: error.message
    });
  }
};

/**
 * GET EARLY CHECK-IN AVAILABLE FOR PROPERTY + CHECK-IN DATE
 * Early check-in is allowed only if: (1) no other reservation checks in that day, and (2) no reservation checking out that day has late checkout
 */
export const getEarlyCheckInAvailable = async (req, res) => {
  try {
    const { propertyId, checkInDate } = req.query;
    if (!propertyId || !checkInDate) {
      return res.status(400).json({
        message: "propertyId and checkInDate are required"
      });
    }
    const property = await Property.findById(propertyId).select("earlyCheckInFeePercentage");
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }
    const checkInYMD = typeof checkInDate === "string" && checkInDate.match(/^\d{4}-\d{2}-\d{2}$/)
      ? checkInDate
      : new Date(checkInDate).toISOString().split("T")[0];
    const startOfDay = new Date(checkInYMD + "T00:00:00.000Z");
    const endOfDay = new Date(checkInYMD + "T23:59:59.999Z");

    // Another reservation already checking in on this date?
    const sameDayCheckIn = await Reservation.findOne({
      property: propertyId,
      status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
      checkInDate: { $gte: startOfDay, $lte: endOfDay }
    }).select("_id");
    if (sameDayCheckIn) {
      return res.status(200).json({
        allowed: false,
        reason: "Another guest is checking in on this date"
      });
    }

    // Any reservation checking out on this date with late checkout?
    const checkoutSameDayWithLate = await Reservation.findOne({
      property: propertyId,
      status: { $in: ["Pending", "Confirmed", "CheckedIn"] },
      checkOutDate: { $gte: startOfDay, $lte: endOfDay },
      lateCheckOutHours: { $gt: 0 }
    }).select("lateCheckOutHours");
    if (checkoutSameDayWithLate) {
      return res.status(200).json({
        allowed: false,
        reason: "Previous guest has late checkout on this date"
      });
    }

    const hasEarlyCheckInFee = (property.earlyCheckInFeePercentage || 0) > 0;
    return res.status(200).json({
      allowed: hasEarlyCheckInFee,
      reason: hasEarlyCheckInFee ? null : "Early check-in is not offered for this property"
    });
  } catch (error) {
    console.error("Error checking early check-in availability:", error);
    res.status(500).json({
      message: "Failed to check early check-in availability",
      error: error.message
    });
  }
};

/**
 * GET AVAILABLE DATES FOR PROPERTY
 * Check which dates are available for a property
 */
export const getAvailableDates = async (req, res) => {
  try {
    const { propertyId, startDate, endDate } = req.query;

    if (!propertyId) {
      return res.status(400).json({
        message: "propertyId is required"
      });
    }

    const property = await Property.findById(propertyId);
    if (!property) {
      return res.status(404).json({ message: "Property not found" });
    }

    if (property.status !== "Approved" && property.status !== "Active") {
      return res.status(400).json({
        message: `Property is not available for booking. Current status: ${property.status}`
      });
    }

    // Get all active reservations for this property
    const reservations = await Reservation.find({
      property: propertyId,
      status: { $in: ["Pending", "Confirmed", "CheckedIn"] }
    }).select("checkInDate checkOutDate");

    // Get all approved closure requests for this property
    const closureRequests = await PropertyClosureRequest.find({
      property: propertyId,
      status: "Approved"
    }).select("startDate endDate");

    // YYYY-MM-DD in local time (avoids UTC shifting booked dates e.g. Feb 15 → Feb 14)
    const toLocalYMD = (date) => {
      const d = new Date(date);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };

    // Calculate blocked dates from reservations (checkIn inclusive, checkOut exclusive = nights stayed)
    const blockedDates = new Set();
    reservations.forEach(reservation => {
      const checkIn = new Date(reservation.checkInDate);
      const checkOut = new Date(reservation.checkOutDate);
      const checkInLocal = new Date(checkIn.getFullYear(), checkIn.getMonth(), checkIn.getDate());
      const checkOutLocal = new Date(checkOut.getFullYear(), checkOut.getMonth(), checkOut.getDate());
      for (let d = new Date(checkInLocal); d < checkOutLocal; d.setDate(d.getDate() + 1)) {
        blockedDates.add(toLocalYMD(d));
      }
    });

    // Add blocked dates from approved closure requests
    closureRequests.forEach(closure => {
      const start = new Date(closure.startDate);
      const end = new Date(closure.endDate);
      const startLocal = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      const endLocal = new Date(end.getFullYear(), end.getMonth(), end.getDate());
      for (let d = new Date(startLocal); d <= endLocal; d.setDate(d.getDate() + 1)) {
        blockedDates.add(toLocalYMD(d));
      }
    });

    // If date range is provided, return availability for that range
    if (startDate && endDate) {
      const start = new Date(startDate);
      const end = new Date(endDate);
      const availableDates = [];
      const unavailableDates = [];

      for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d <= end; d.setDate(d.getDate() + 1)) {
        const dateStr = toLocalYMD(d);
        if (blockedDates.has(dateStr)) {
          unavailableDates.push(dateStr);
        } else {
          availableDates.push(dateStr);
        }
      }

      return res.status(200).json({
        message: "Availability retrieved successfully",
        propertyId,
        dateRange: { startDate, endDate },
        availableDates,
        unavailableDates,
        totalAvailable: availableDates.length,
        totalUnavailable: unavailableDates.length
      });
    }

    // Return all blocked dates
    res.status(200).json({
      message: "Blocked dates retrieved successfully",
      propertyId,
      blockedDates: Array.from(blockedDates)
    });
  } catch (error) {
    console.error("Error fetching available dates:", error);
    res.status(500).json({
      message: "Failed to fetch available dates",
      error: error.message
    });
  }
};

/**
 * GET RESERVATION STATISTICS
 * Super Admin only - Get comprehensive statistics about reservations
 */
export const getReservationStatistics = async (req, res) => {
  try {
    // Check if user is Super Admin
    if (req.user.role !== "Super_Admin" && req.user.role !== "Super Admin") {
      return res.status(403).json({
        message: "Forbidden: Only Super Admins can view reservation statistics"
      });
    }

    // Get all reservations with populated property data
    const reservations = await Reservation.find({})
      .populate("property", "title profitPercentage")
      .lean();

    // Calculate statistics
    const totalBookings = reservations.length;
    
    // Status breakdown
    const statusCounts = {
      Confirmed: 0,
      CheckedIn: 0,
      CheckedOut: 0,
      Cancelled: 0,
      Refunded: 0,
      Pending: 0
    };
    
    // Financial calculations
    let totalRevenue = 0;
    let totalPlatformFees = 0;
    let totalInsuranceDeposits = 0;
    let totalPropertyOwnerRevenue = 0;
    
    // Monthly data for trends (last 12 months)
    const monthlyData = {};
    const monthlyRevenue = {};
    const monthlyBookings = {};
    
    // Initialize last 12 months
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      monthlyData[monthKey] = { revenue: 0, bookings: 0, platformFees: 0 };
      monthlyRevenue[monthKey] = 0;
      monthlyBookings[monthKey] = 0;
    }

    reservations.forEach((reservation) => {
      // Status counts
      const status = reservation.status || "Pending";
      if (statusCounts.hasOwnProperty(status)) {
        statusCounts[status]++;
      }

      // Financial calculations
      const totalAmount = reservation.pricing?.totalAmount || 0;
      const profitPercentage = reservation.property?.profitPercentage || 0;
      const platformFee = (totalAmount * profitPercentage) / 100;
      const insuranceDeposit = reservation.pricing?.insurancePrice || reservation.property?.insurancePrice || 0;
      const additionalCharges = reservation.checkOut?.additionalCharges || 0;
      const propertyOwnerRevenue = totalAmount - platformFee - additionalCharges;

      totalRevenue += totalAmount;
      totalPlatformFees += platformFee;
      totalInsuranceDeposits += insuranceDeposit;
      totalPropertyOwnerRevenue += propertyOwnerRevenue;

      // Monthly trends (based on check-in date or creation date)
      const date = reservation.checkInDate ? new Date(reservation.checkInDate) : new Date(reservation.createdAt);
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      
      if (monthlyData[monthKey]) {
        monthlyData[monthKey].revenue += totalAmount;
        monthlyData[monthKey].bookings += 1;
        monthlyData[monthKey].platformFees += platformFee;
        monthlyRevenue[monthKey] += totalAmount;
        monthlyBookings[monthKey] += 1;
      }
    });

    // Convert monthly data to arrays for charts
    const monthlyLabels = Object.keys(monthlyData);
    const monthlyRevenueData = monthlyLabels.map(key => monthlyData[key].revenue);
    const monthlyBookingsData = monthlyLabels.map(key => monthlyData[key].bookings);
    const monthlyPlatformFeesData = monthlyLabels.map(key => monthlyData[key].platformFees);

    // Calculate averages
    const averageBookingValue = totalBookings > 0 ? totalRevenue / totalBookings : 0;
    const averagePlatformFee = totalBookings > 0 ? totalPlatformFees / totalBookings : 0;

    // Occupancy rate (checked in or checked out vs total)
    const completedBookings = statusCounts.CheckedIn + statusCounts.CheckedOut;
    const occupancyRate = totalBookings > 0 ? (completedBookings / totalBookings) * 100 : 0;

    res.status(200).json({
      message: "Reservation statistics retrieved successfully",
      statistics: {
        overview: {
          totalBookings,
          totalRevenue,
          totalPlatformFees,
          totalInsuranceDeposits,
          totalPropertyOwnerRevenue,
          averageBookingValue,
          averagePlatformFee,
          occupancyRate: Math.round(occupancyRate * 100) / 100
        },
        statusBreakdown: statusCounts,
        monthlyTrends: {
          labels: monthlyLabels,
          revenue: monthlyRevenueData,
          bookings: monthlyBookingsData,
          platformFees: monthlyPlatformFeesData
        }
      }
    });
  } catch (error) {
    console.error("Error fetching reservation statistics:", error);
    res.status(500).json({
      message: "Failed to fetch reservation statistics",
      error: error.message
    });
  }
};

/**
 * GET ITEMS TO PROCESS
 * List reservations with missing items (to replace) or damaged items (cost to send)
 * Admin & Super Admin only
 */
export const getItemsToProcess = async (req, res) => {
  try {
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";
    if (!isAdmin) {
      return res.status(403).json({ message: "Forbidden: Admin or Super Admin required" });
    }

    const reservations = await Reservation.find({
      status: "CheckedOut",
      $or: [
        { "checkOut.missingItems.0": { $exists: true } },
        { "checkOut.damagedItems.0": { $exists: true } }
      ]
    })
      .populate({
        path: "property",
        select: "title shortId address assignedCheckInOutAgent",
        populate: { path: "assignedCheckInOutAgent", select: "fullName email phone" }
      })
      .populate("client", "fullName firstName lastName email phone")
      .populate("assignedCheckInOutAgent", "fullName email phone")
      .sort({ "checkOut.checkedOutAt": -1 })
      .lean();

    const items = reservations
      .filter(r => {
        const hasUnreplacedMissing = (r.checkOut?.missingItems || []).some(m => !m.replaced);
        const damaged = r.checkOut?.damagedItems || [];
        const hasUnsentDamaged = damaged.some(d => !d.costSentAt);
        const hasUnmaintainedDamaged = damaged.some(d => d.costSentAt && !d.resolved);
        return hasUnreplacedMissing || hasUnsentDamaged || hasUnmaintainedDamaged;
      })
      .map(r => {
        const missing = r.checkOut?.missingItems || [];
        const damaged = r.checkOut?.damagedItems || [];
        return {
          ...r,
          unreplacedMissingCount: missing.filter(m => !m.replaced).length,
          unsentDamagedCount: damaged.filter(d => !d.costSentAt).length,
          unmaintainedDamagedCount: damaged.filter(d => d.costSentAt && !d.resolved).length
        };
      });

    res.status(200).json({ reservations: items });
  } catch (error) {
    console.error("Error fetching items to process:", error);
    res.status(500).json({ message: "Failed to fetch items", error: error.message });
  }
};

/**
 * MARK MISSING ITEM AS REPLACED
 * Admin & Super Admin only
 */
export const markMissingItemReplaced = async (req, res) => {
  try {
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";
    if (!isAdmin) {
      return res.status(403).json({ message: "Forbidden: Admin or Super Admin required" });
    }

    const { id, index } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    const reservation = await Reservation.findById(id);
    if (!reservation) return res.status(404).json({ message: "Reservation not found" });

    const missingItems = reservation.checkOut?.missingItems || [];
    const idx = parseInt(index, 10);
    if (idx < 0 || idx >= missingItems.length) {
      return res.status(400).json({ message: "Invalid missing item index" });
    }

    if (missingItems[idx].replaced) {
      return res.status(400).json({ message: "Item already marked as replaced" });
    }

    missingItems[idx].replaced = true;
    missingItems[idx].replacedAt = new Date();
    missingItems[idx].replacedBy = req.user.id;
    reservation.checkOut.missingItems = missingItems;
    reservation.markModified("checkOut.missingItems");
    await reservation.save();

    await reservation.populate([
      { path: "property", select: "title" },
      { path: "client", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Item marked as replaced",
      reservation
    });
  } catch (error) {
    console.error("Error marking item replaced:", error);
    res.status(500).json({ message: "Failed to update", error: error.message });
  }
};

/**
 * MARK DAMAGED ITEM AS MAINTAINED
 * Admin & Super Admin only. Cost must have been sent first.
 */
export const markDamagedItemMaintained = async (req, res) => {
  try {
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";
    if (!isAdmin) {
      return res.status(403).json({ message: "Forbidden: Admin or Super Admin required" });
    }

    const { id, index } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    const reservation = await Reservation.findById(id);
    if (!reservation) return res.status(404).json({ message: "Reservation not found" });

    const damagedItems = reservation.checkOut?.damagedItems || [];
    const idx = parseInt(index, 10);
    if (idx < 0 || idx >= damagedItems.length) {
      return res.status(400).json({ message: "Invalid damaged item index" });
    }

    if (damagedItems[idx].resolved) {
      return res.status(400).json({ message: "Item already marked as maintained" });
    }

    if (!damagedItems[idx].costSentAt) {
      return res.status(400).json({ message: "Cost must be sent before marking as maintained" });
    }

    damagedItems[idx].resolved = true;
    damagedItems[idx].resolvedAt = new Date();
    damagedItems[idx].resolvedBy = req.user.id;
    damagedItems[idx].resolutionType = "maintained";
    reservation.checkOut.damagedItems = damagedItems;
    reservation.markModified("checkOut.damagedItems");
    await reservation.save();

    await reservation.populate([
      { path: "property", select: "title" },
      { path: "client", select: "fullName email" }
    ]);

    res.status(200).json({
      message: "Item marked as maintained",
      reservation
    });
  } catch (error) {
    console.error("Error marking damaged item maintained:", error);
    res.status(500).json({ message: "Failed to update", error: error.message });
  }
};

/**
 * SUBMIT DAMAGED ITEMS COSTS & SEND EMAIL
 * Admin enters costs for damaged items; deducts from remaining insurance; sends email to customer
 * Admin & Super Admin only
 */
export const submitDamagedItemsCosts = async (req, res) => {
  try {
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";
    if (!isAdmin) {
      return res.status(403).json({ message: "Forbidden: Admin or Super Admin required" });
    }

    const { id } = req.params;
    const { costs } = req.body; // Array of { index, cost } or { 0: 100, 1: 50 } style

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ message: "Reservation not found" });
    }

    const reservation = await Reservation.findById(id)
      .populate("property", "title")
      .populate("client", "fullName firstName lastName email");

    if (!reservation) return res.status(404).json({ message: "Reservation not found" });

    const damagedItems = reservation.checkOut?.damagedItems || [];
    if (damagedItems.length === 0) {
      return res.status(400).json({ message: "No damaged items on this reservation" });
    }

    const insuranceAmount = reservation.pricing?.insurancePrice || reservation.property?.insurancePrice || 0;
    const missingDeduction = reservation.checkOut?.insuranceDeduction || 0;
    const existingDamagedDeduction = reservation.checkOut?.damagedItemsDeduction || 0;
    const remainingInsurance = Math.max(0, insuranceAmount - missingDeduction - existingDamagedDeduction);

    const costsMap = {};
    if (Array.isArray(costs)) {
      costs.forEach(c => {
        const idx = c.index != null ? parseInt(c.index, 10) : c.i;
        const cost = typeof c.cost === "number" ? c.cost : parseFloat(c.cost) || 0;
        if (idx >= 0 && cost > 0) costsMap[idx] = cost;
      });
    } else if (costs && typeof costs === "object") {
      Object.entries(costs).forEach(([k, v]) => {
        const idx = parseInt(k, 10);
        const cost = typeof v === "number" ? v : parseFloat(v) || 0;
        if (!isNaN(idx) && idx >= 0 && cost > 0) costsMap[idx] = cost;
      });
    }

    let totalDamagedCost = 0;
    for (let i = 0; i < damagedItems.length; i++) {
      const cost = costsMap[i];
      if (cost != null && cost > 0) {
        damagedItems[i].cost = cost;
        damagedItems[i].costSentAt = new Date();
        damagedItems[i].costSentBy = req.user.id;
        totalDamagedCost += cost;
      }
    }

    const deductableAmount = Math.min(totalDamagedCost, remainingInsurance);
    const newDamagedDeduction = (reservation.checkOut?.damagedItemsDeduction || 0) + deductableAmount;
    reservation.checkOut.damagedItemsDeduction = newDamagedDeduction;
    reservation.checkOut.damagedItems = damagedItems;
    reservation.markModified("checkOut");
    await reservation.save();

    const currency = reservation.pricing?.currency || "EGP";
    const formatAmount = (amt) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 0 }).format(amt || 0);
    const clientName = reservation.client?.fullName || [reservation.client?.firstName, reservation.client?.lastName].filter(Boolean).join(" ") || "Valued Guest";
    const contactEmail = process.env.CONTACT_EMAIL || process.env.SUPER_ADMIN_EMAIL || "support@hostglobal.com";
    const supportPhone = process.env.SUPPORT_PHONE || "";
    const contactInfo = supportPhone
      ? `Please contact us via email at <a href="mailto:${contactEmail}">${contactEmail}</a> or by phone at ${supportPhone}.`
      : `Please contact us via email at <a href="mailto:${contactEmail}">${contactEmail}</a>.`;

    const itemsWithCost = damagedItems.filter(d => d.cost != null && d.cost > 0);
    const damagedListHtml = itemsWithCost.map(d =>
      `<li><strong>${(typeof d.name === "string" ? d.name : d.name?.en) || "Item"}</strong>${d.description ? ` - ${d.description}` : ""} (Damaged): ${formatAmount(d.cost)}</li>`
    ).join("");

    const missingItems = reservation.checkOut?.missingItems || [];
    const missingListHtml = missingItems.map(m =>
      `<li><strong>${m.name}</strong>${m.quantity > 1 ? ` (${m.quantity} pcs)` : ""} (Missing): ${formatAmount(m.clientPrice || 0)}</li>`
    ).join("");

    const amountReturned = Math.max(0, insuranceAmount - missingDeduction - newDamagedDeduction);

    const fullReportHtml = `
      <h3 style="margin-top: 0; color: #333;">Full Insurance Deduction Report</h3>
      <p><strong>Reason for each deduction:</strong></p>
      ${missingListHtml ? `<p style="margin-bottom: 4px;"><strong>Missing items (deducted at check-out):</strong></p><ul style="margin-top: 0;">${missingListHtml}</ul>` : ""}
      ${damagedListHtml ? `<p style="margin-bottom: 4px;"><strong>Damaged items (cost sent now):</strong></p><ul style="margin-top: 0;">${damagedListHtml}</ul>` : ""}
      <hr style="border: none; border-top: 1px solid #ddd; margin: 12px 0;" />
      <p><strong>Total insurance amount:</strong> ${formatAmount(insuranceAmount)}</p>
      <p><strong>Total deducted (missing items):</strong> ${formatAmount(missingDeduction)}</p>
      <p><strong>Total deducted (damaged items):</strong> ${formatAmount(deductableAmount)}</p>
      <p><strong>Total deductions:</strong> ${formatAmount(missingDeduction + deductableAmount)}</p>
      <p><strong>Amount to be returned:</strong> ${formatAmount(amountReturned)}</p>
      <p>This amount will be reversed to your account within <strong>10 to 14 business days</strong>.</p>
    `;

    if (reservation.client?.email) {
      await sendNotificationEmail({
        to: reservation.client.email,
        subject: `Damaged Items Cost - Full Report - Reservation ${reservation.reservationNumber}`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px;">
            <h2 style="color: #333;">Insurance Deduction – Full Report</h2>
            <p>Dear ${clientName},</p>
            <p>Following the check-out inspection of your stay at <strong>${getDisplayTitle(reservation.property)}</strong>, please find below the complete report of all deductions from your insurance:</p>
            <div style="background: #fff3e0; padding: 15px; border-radius: 5px; margin: 15px 0; border: 1px solid #ffcc80;">
              ${fullReportHtml}
            </div>
            <p>If you believe this is a mistake, ${contactInfo}</p>
          </div>
        `
      });
    }

    res.status(200).json({
      message: "Damaged items costs saved and email sent to customer",
      reservation,
      deductableAmount,
      amountReturned
    });
  } catch (error) {
    console.error("Error submitting damaged items costs:", error);
    res.status(500).json({ message: "Failed to submit costs", error: error.message });
  }
};

/**
 * GET ITEMS REPORT
 * Full report of all past replaced and damaged items (Admin & Super Admin)
 */
export const getItemsReport = async (req, res) => {
  try {
    const userRole = req.user.role;
    const isAdmin = userRole === "Admin" || userRole === "Super_Admin" || userRole === "Super Admin";
    if (!isAdmin) {
      return res.status(403).json({ message: "Forbidden: Admin or Super Admin required" });
    }

    const reservations = await Reservation.find({
      status: "CheckedOut",
      $or: [
        { "checkOut.missingItems.0": { $exists: true } },
        { "checkOut.damagedItems.0": { $exists: true } }
      ]
    })
      .populate("property", "title shortId address")
      .populate("client", "fullName firstName lastName email phone")
      .populate("checkOut.checkedOutBy", "fullName email")
      .sort({ "checkOut.checkedOutAt": -1 })
      .lean();

    const reportRows = [];

    for (const r of reservations) {
      const missingItems = r.checkOut?.missingItems || [];
      const damagedItems = r.checkOut?.damagedItems || [];
      const propertyTitle = getDisplayTitle(r.property);
      const clientName = r.client?.fullName || [r.client?.firstName, r.client?.lastName].filter(Boolean).join(" ") || "N/A";
      const checkedOutAt = r.checkOut?.checkedOutAt ? new Date(r.checkOut.checkedOutAt) : null;

      for (let i = 0; i < missingItems.length; i++) {
        const m = missingItems[i];
        reportRows.push({
          reservationId: r._id,
          reservationNumber: r.reservationNumber,
          propertyTitle,
          clientName,
          clientEmail: r.client?.email,
          checkedOutAt,
          type: "Replaced",
          itemName: m.name,
          itemNameAr: m.nameAr,
          quantity: m.quantity || 1,
          amount: m.clientPrice || 0,
          reason: "Missing (to be replaced)",
          status: m.replaced ? "Replaced" : "Pending",
          replacedAt: m.replacedAt ? new Date(m.replacedAt) : null,
          replacedBy: m.replacedBy,
        });
      }

      for (let i = 0; i < damagedItems.length; i++) {
        const d = damagedItems[i];
        let status = "Pending";
        if (d.resolved && d.resolutionType === "maintained") status = "Maintained";
        else if (d.costSentAt) status = "Cost sent";
        reportRows.push({
          reservationId: r._id,
          reservationNumber: r.reservationNumber,
          propertyTitle,
          clientName,
          clientEmail: r.client?.email,
          checkedOutAt,
          type: "Damaged",
          itemName: (typeof d.name === "string" ? d.name : d.name?.en) || "",
          itemNameAr: d.nameAr,
          description: d.description,
          quantity: 1,
          amount: d.cost || 0,
          reason: "Damaged",
          status,
          costSentAt: d.costSentAt ? new Date(d.costSentAt) : null,
          costSentBy: d.costSentBy,
          resolvedAt: d.resolvedAt ? new Date(d.resolvedAt) : null,
          resolvedBy: d.resolvedBy,
        });
      }
    }

    res.status(200).json({
      report: reportRows,
      total: reportRows.length,
    });
  } catch (error) {
    console.error("Error fetching items report:", error);
    res.status(500).json({ message: "Failed to fetch report", error: error.message });
  }
};
