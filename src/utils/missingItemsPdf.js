/**
 * Generate Missing Items PDF for property owners
 * Contains: logo, contact info, missing items table (name + quantity, price),
 * expected dates, income projection (auto-calculated)
 */
import PDFDocument from "pdfkit";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Default contact info - can be overridden by env
const COMPANY_NAME = process.env.COMPANY_NAME || "Host Global";
const COMPANY_EMAIL = process.env.COMPANY_EMAIL || process.env.EMAIL_USER || "support@hostglobal.com";
const COMPANY_PHONE = process.env.COMPANY_PHONE || "";
const COMPANY_ADDRESS = process.env.COMPANY_ADDRESS || "";
const LOGO_PATH = process.env.PDF_LOGO_PATH || null;

/**
 * Calculate income projections
 * @param {number} pricePerDay - Price per day in EGP
 * @param {number} occupancyRate - 0-100
 * @param {number} companyPercentage - 0-100
 * @param {number} bookingWebsitePercentage - 0-100
 * @returns {{ incomePerDay, incomePerMonth, incomePerYear, grossRevenuePerDay }}
 */
export function calculateIncomeProjection(pricePerDay, occupancyRate, companyPercentage, bookingWebsitePercentage) {
  const pDay = parseFloat(pricePerDay) || 0;
  const occ = (parseFloat(occupancyRate) || 0) / 100;
  const compPct = (parseFloat(companyPercentage) || 0) / 100;
  const bookPct = (parseFloat(bookingWebsitePercentage) || 0) / 100;

  const grossRevenuePerDay = pDay * occ; // average revenue per day
  const totalDeductions = compPct + bookPct;
  const ownerShare = Math.max(0, 1 - totalDeductions);
  const incomePerDay = grossRevenuePerDay * ownerShare;
  const incomePerMonth = incomePerDay * 30;
  const incomePerYear = incomePerDay * 365;

  return {
    incomePerDay,
    incomePerMonth,
    incomePerYear,
    grossRevenuePerDay,
    ownerShare,
  };
}

/**
 * Generate Missing Items PDF buffer
 * @param {Object} options
 * @param {string} ownerName
 * @param {string} propertyTitle
 * @param {Array<{name:string, quantity?:number, price:number}>} items
 * @param {string} expectedDate - Expected date apartment ready for renting
 * @param {string} expectedDateApprovalToListing - Expected date from approval to listing
 * @param {string} [customMessage]
 * @param {number} [pricePerDay]
 * @param {number} [occupancyRate]
 * @param {number} [companyPercentage]
 * @param {number} [bookingWebsitePercentage]
 * @returns {Promise<Buffer>}
 */
export async function generateMissingItemsPdf(options) {
  const {
    ownerName = "",
    propertyTitle = "Property",
    items = [],
    expectedDate,
    expectedDateApprovalToListing,
    customMessage,
    pricePerDay = 0,
    occupancyRate = 0,
    companyPercentage = 0,
    bookingWebsitePercentage = 0,
  } = options;

  const totalAmount = items.reduce((sum, i) => sum + (parseFloat(i.price) || 0), 0);
  const projection = calculateIncomeProjection(pricePerDay, occupancyRate, companyPercentage, bookingWebsitePercentage);

  const doc = new PDFDocument({ margin: 50, size: "A4" });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));

  return new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const margin = 50;
    let y = 50;

    // Logo - if path provided and exists (PDFKit needs PNG/JPG, not SVG)
    const logoPath = LOGO_PATH ? path.resolve(LOGO_PATH) : null;
    const hasLogo = logoPath && (logoPath.endsWith(".png") || logoPath.endsWith(".jpg") || logoPath.endsWith(".jpeg")) && fs.existsSync(logoPath);
    if (hasLogo) {
      doc.image(logoPath, margin, y, { width: 120 });
      y += 50;
    } else {
      doc.fontSize(24).fillColor("#1976d2").text(COMPANY_NAME, margin, y);
      y += 40;
    }

    // Contact information
    doc.fontSize(10).fillColor("#666");
    const contactParts = [COMPANY_EMAIL];
    if (COMPANY_PHONE) contactParts.push(COMPANY_PHONE);
    if (COMPANY_ADDRESS) contactParts.push(COMPANY_ADDRESS);
    doc.text(contactParts.join(" | "), margin, y);
    y += 30;

    // Title
    doc.fontSize(18).fillColor("#333").text("Missing Items - Action Required", margin, y);
    y += 30;

    doc.fontSize(11).fillColor("#333");
    doc.text(`Dear ${ownerName},`, margin, y);
    y += 20;
    doc.text(
      `Following the inspection of your property "${propertyTitle}", we found the following items that need to be addressed:`,
      margin,
      y,
      { width: 495, align: "left" }
    );
    y += 30;

    // Items table
    const tableTop = y;
    const col1 = margin;
    const col2 = margin + 80;
    const col3 = margin + 350;
    const col4 = margin + 430;

    doc.fontSize(10).fillColor("#333");
    doc.font("Helvetica-Bold").text("#", col1, tableTop).text("Item", col2, tableTop).text("Qty", col3, tableTop).text("Price (EGP)", col4, tableTop);
    doc.font("Helvetica");
    y = tableTop + 20;

    items.forEach((item, idx) => {
      const name = (item.name || item.item || "").trim();
      const qty = item.quantity != null ? String(item.quantity) : "1";
      const price = parseFloat(item.price) || 0;
      const displayName = name ? (qty !== "1" ? `${name} ${qty}` : name) : "—";

      doc.text(String(idx + 1), col1, y).text(displayName, col2, y, { width: 260 }).text(qty, col3, y).text(price.toLocaleString(), col4, y);
      y += 22;
    });

    doc.font("Helvetica-Bold").text("Total", col2, y).text(totalAmount.toLocaleString() + " EGP", col4, y);
    doc.font("Helvetica");
    y += 35;

    // Expected dates
    const formatDate = (d) => (d ? new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }) : "TBD");

    doc.font("Helvetica-Bold").text("Expected date your apartment will be ready for renting in our system and begin earning money:", margin, y);
    doc.font("Helvetica").text(formatDate(expectedDate), margin + 20, y + 16);
    y += 45;

    doc.font("Helvetica-Bold").text("Expected date from approval to listing phase:", margin, y);
    doc.font("Helvetica").text(formatDate(expectedDateApprovalToListing), margin + 20, y + 16);
    y += 45;

    if (customMessage) {
      doc.font("Helvetica-Bold").text("Additional notes:", margin, y);
      doc.font("Helvetica").text(customMessage, margin + 20, y + 16, { width: 475 });
      y += 50;
    }

    // Income projection section
    if (pricePerDay > 0 || occupancyRate > 0) {
      y += 10;
      doc.fontSize(14).font("Helvetica-Bold").fillColor("#1976d2").text("Income Projection (if you complete the above items)", margin, y);
      y += 28;

      doc.fontSize(10).font("Helvetica").fillColor("#333");
      doc.text(`Price per day: ${parseFloat(pricePerDay).toLocaleString()} EGP`, margin, y);
      y += 18;
      doc.text(`Occupancy rate: ${parseFloat(occupancyRate)}%`, margin, y);
      y += 18;
      doc.text(`Company percentage: ${parseFloat(companyPercentage)}%`, margin, y);
      y += 18;
      doc.text(`Booking website percentage: ${parseFloat(bookingWebsitePercentage)}%`, margin, y);
      y += 25;

      doc.font("Helvetica-Bold").fillColor("#2e7d32");
      doc.text(`Your estimated income per day: ${projection.incomePerDay.toFixed(2)} EGP`, margin, y);
      y += 20;
      doc.text(`Your estimated income per month: ${projection.incomePerMonth.toFixed(2)} EGP`, margin, y);
      y += 20;
      doc.text(`Your estimated income per year: ${projection.incomePerYear.toFixed(2)} EGP`, margin, y);
      y += 35;
    }

    doc.font("Helvetica").fillColor("#666").fontSize(10);
    doc.text("Please complete these items to proceed with the approval of your property listing.", margin, y);
    y += 25;
    doc.text("Best regards,", margin, y);
    doc.text(COMPANY_NAME + " Team", margin, y + 16);

    doc.end();
  });
}
