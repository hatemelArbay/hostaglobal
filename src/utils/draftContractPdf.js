/**
 * Generate Draft Contract PDF for property owners
 * Sent when Super Admin approves to Inspection Offer (Inspection_Completed → Inspection_Offer)
 * Contains: logo, contact info, property details, draft rental agreement terms
 */
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const PDFDocument = require("pdfkit");

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const COMPANY_NAME = process.env.COMPANY_NAME || "HOSTA GLOBAL";
const COMPANY_EMAIL = process.env.COMPANY_EMAIL || process.env.EMAIL_USER || "support@hostaglobal.com";
const COMPANY_PHONE = process.env.COMPANY_PHONE || "";
const COMPANY_ADDRESS = process.env.COMPANY_ADDRESS || "";
const LOGO_PATH = process.env.PDF_LOGO_PATH || null;
const HEADER_COLOR = "#1D2A3B";
const ACCENT_COLOR = "#D5B577";
const BODY_COLOR = "#333333";
const MUTED_COLOR = "#666666";

/**
 * Generate Draft Contract PDF buffer
 * @param {Object} options
 * @param {string} ownerName
 * @param {string} ownerEmail
 * @param {string} propertyTitle
 * @param {string} propertyAddress
 * @param {string} propertyCity
 * @param {string} propertyType
 * @param {number} rooms
 * @param {number} bathrooms
 * @returns {Promise<Buffer>}
 */
export async function generateDraftContractPdf(options) {
  const {
    ownerName = "",
    ownerEmail = "",
    propertyTitle = "Property",
    propertyAddress = "",
    propertyCity = "",
    propertyCountry = "",
    propertyType = "",
    rooms = "",
    bathrooms = "",
  } = options;

  const doc = new PDFDocument({ margin: 50, size: "A4" });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));

  return new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const margin = 50;
    const pageWidth = 595;
    let y = 0;

    // Header bar (company name only, no contact below title)
    doc.rect(0, 0, pageWidth, 56).fill(HEADER_COLOR);
    y = 18;
    doc.fontSize(20).fillColor(ACCENT_COLOR).font("Helvetica-Bold").text(COMPANY_NAME, margin, y);
    doc.font("Helvetica");
    y = 78;

    // Title
    doc.fontSize(14).fillColor(HEADER_COLOR).font("Helvetica-Bold").text("DRAFT RENTAL LISTING AGREEMENT", margin, y);
    doc.font("Helvetica");
    y += 28;

    doc.fontSize(10).fillColor(BODY_COLOR);
    doc.text("This is a draft contract for your review. Final terms will be confirmed upon approval.", margin, y, { width: 495 });
    y += 25;

    // Property details
    doc.fillColor(HEADER_COLOR).font("Helvetica-Bold").text("Property Details", margin, y);
    doc.fillColor(BODY_COLOR).font("Helvetica");
    y += 18;
    doc.text(`Property: ${propertyTitle}`, margin + 15, y);
    y += 15;
    doc.text(`Address: ${propertyAddress || "N/A"}${propertyCity ? `, ${propertyCity}` : ""}${propertyCountry ? `, ${propertyCountry}` : ""}`, margin + 15, y);
    y += 15;
    if (propertyType) {
      doc.text(`Type: ${propertyType}`, margin + 15, y);
      y += 15;
    }
    if (rooms || bathrooms) {
      doc.text(`Rooms: ${rooms || "N/A"} | Bathrooms: ${bathrooms || "N/A"}`, margin + 15, y);
      y += 20;
    } else {
      y += 5;
    }

    // Owner details
    doc.fillColor(HEADER_COLOR).font("Helvetica-Bold").text("Property Owner", margin, y);
    doc.fillColor(BODY_COLOR).font("Helvetica");
    y += 18;
    doc.text(`Name: ${ownerName || "N/A"}`, margin + 15, y);
    y += 15;
    doc.text(`Email: ${ownerEmail || "N/A"}`, margin + 15, y);
    y += 25;

    // Draft terms
    doc.fillColor(HEADER_COLOR).font("Helvetica-Bold").text("Draft Agreement Terms", margin, y);
    doc.fillColor(BODY_COLOR).font("Helvetica");
    y += 20;

    const terms = [
      `1. ${COMPANY_NAME} will list your property on its platform for short-term rentals.`,
      "2. Pricing, commission structure, and listing details will be finalized upon approval.",
      "3. You agree to maintain the property in good condition and comply with inspection requirements.",
      `4. Check-in/check-out procedures will be managed by ${COMPANY_NAME} or its assigned agents.`,
      "5. Insurance and maintenance terms will be confirmed in the final agreement.",
      "6. This draft is for review only. Please await further instructions to sign the final contract.",
    ];

    terms.forEach((t) => {
      doc.text(t, margin + 10, y, { width: 480 });
      y += 20;
    });
    y += 15;

    doc.fontSize(9).fillColor(MUTED_COLOR);
    doc.text("— End of Draft —", margin, y);
    y += 24;

    // Contact information at the end of the PDF
    doc.fillColor(HEADER_COLOR).font("Helvetica-Bold").fontSize(10).text("Contact Information", margin, y);
    doc.fillColor(BODY_COLOR).font("Helvetica").fontSize(9);
    y += 18;
    if (COMPANY_EMAIL) {
      doc.text(`Email: ${COMPANY_EMAIL}`, margin, y);
      y += 14;
    }
    if (COMPANY_PHONE) {
      doc.text(`Phone: ${COMPANY_PHONE}`, margin, y);
      y += 14;
    }
    if (COMPANY_ADDRESS) {
      doc.text(`Address: ${COMPANY_ADDRESS}`, margin, y, { width: 495 });
      y += 18;
    } else {
      y += 4;
    }
    doc.fillColor(ACCENT_COLOR).font("Helvetica-Bold").fontSize(9).text(`${COMPANY_NAME} Team`, margin, y);
    doc.fillColor(MUTED_COLOR).font("Helvetica").fontSize(8).text(COMPANY_NAME, margin, y + 12);

    doc.end();
  });
}
