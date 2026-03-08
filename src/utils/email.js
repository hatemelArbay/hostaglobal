import nodemailer from "nodemailer";

const COMPANY_NAME = "Hosta Global";

// Gmail configuration - supports both port 465 (SSL) and 587 (TLS)
const emailPort = parseInt(process.env.EMAIL_PORT) || 587;
const isSecure = emailPort === 465;

export const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || "smtp.gmail.com",
  port: emailPort,
  secure: isSecure,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  },
  connectionTimeout: 10000, // 10s - avoid long hang on startup
  greetingTimeout: 10000,
  ...(emailPort === 587 && {
    requireTLS: true,
    tls: {
      rejectUnauthorized: false
    }
  })
});

// Verify transporter in background; don't block or crash if SMTP is unreachable (e.g. network/firewall)
transporter.verify((error) => {
  if (error) {
    console.warn("⚠️ Email verification skipped or failed (emails may still work when network allows):", error.message || error);
  } else {
    console.log("✅ Email transporter is ready to send emails");
  }
});

export const sendVerificationEmail = async (email, token) => {
  try {
    // Validate email configuration
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      throw new Error("Email credentials are not configured");
    }

    const url = `${process.env.FRONTEND_URL}/verify-email/${token}`;
    
    const mailOptions = {
      from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: `Verify your email - ${COMPANY_NAME}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #333;">Email Verification</h2>
          <p>Please click the link below to verify your email address:</p>
          <p>
            <a href="${url}" 
               style="background-color: #4CAF50; color: white; padding: 10px 20px; 
                      text-decoration: none; border-radius: 5px; display: inline-block;">
              Verify Email
            </a>
          </p>
          <p>Or copy and paste this link into your browser:</p>
          <p style="color: #666; word-break: break-all;">${url}</p>
          <p style="color: #999; font-size: 12px; margin-top: 20px;">
            This link will expire in 24 hours.
          </p>
        </div>
      `
    };
    
    const info = await transporter.sendMail(mailOptions);
    console.log("✅ Verification email sent:", info.messageId);
    return info;
  } catch (error) {
    console.error("❌ Error sending verification email:", error);
    throw error;
  }
};

/**
 * Send password reset email (dashboard: staff & property owners)
 * Uses HOSTA Global branded HTML template.
 * @param {string} email - recipient
 * @param {string} token - password reset token
 * @param {string} fullName - user full name for greeting
 */
export const sendPasswordResetEmail = async (email, token, fullName = "User") => {
  try {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      throw new Error("Email credentials are not configured");
    }
    const baseUrl = (process.env.DASHBOARD_URL || process.env.FRONTEND_URL || "").replace(/\/$/, "");
    const resetUrl = `${baseUrl}/authentication/reset-password/${token}`;
    const safeName = escapeHtml(fullName);
    const bodyHtml = `
      <p style="margin: 0 0 20px; color: #333; font-size: 18px; font-weight: 600;">Hello ${safeName},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 15px; line-height: 1.6;">
        We received a request to reset the password for your ${COMPANY_NAME} dashboard account.
      </p>
      <p style="margin: 0 0 24px; color: #555; font-size: 15px; line-height: 1.6;">
        Click the button below to set a new password. This link is valid for <strong>1 hour</strong>.
      </p>
      <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 0 0 24px;">
        <tr>
          <td>
            <a href="${resetUrl}"
               style="display: inline-block; background: linear-gradient(135deg, #b6925b 0%, #a67d4d 100%); color: #ffffff; font-size: 16px; font-weight: 600; text-decoration: none; padding: 14px 32px; border-radius: 8px; box-shadow: 0 4px 14px rgba(182, 146, 91, 0.4);">
              Reset Password
            </a>
          </td>
        </tr>
      </table>
      <p style="margin: 0 0 12px; color: #888; font-size: 13px; line-height: 1.5;">
        If the button doesn't work, copy and paste this link into your browser:
      </p>
      <p style="margin: 0 0 24px; padding: 12px 16px; background-color: #f5f5f5; border-radius: 6px; color: #1D2A3B; font-size: 13px; word-break: break-all;">
        <a href="${resetUrl}" style="color: #D5B577; text-decoration: none;">${resetUrl}</a>
      </p>
      <div style="border-top: 1px solid #e8e8e8; padding-top: 20px; margin-top: 24px;">
        <p style="margin: 0; color: #999; font-size: 12px; line-height: 1.5;">
          If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.
        </p>
      </div>
    `;
    const html = buildHostAEmailHtml({
      titleSubtitle: "Password Reset",
      bodyHtml,
    });
    const mailOptions = {
      from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: `Reset your password - ${COMPANY_NAME}`,
      html,
    };
    const info = await transporter.sendMail(mailOptions);
    console.log("✅ Password reset email sent:", info.messageId);
    return info;
  } catch (error) {
    console.error("❌ Error sending password reset email:", error);
    throw error;
  }
};

/**
 * Get base URL for property/owner links in emails (no trailing slash)
 */
export const getBaseUrl = () => {
  const url = process.env.BASE_URL || process.env.FRONTEND_URL || "";
  return url.replace(/\/$/, "");
};

/**
 * Build property details URL for emails
 */
export const getPropertyLink = (propertyId) => {
  const base = getBaseUrl();
  if (!base) return null;
  return `${base}/properties/${propertyId}`;
};

/**
 * Display helpers: always return an English string, never [object Object] or JSON.
 * Use for property title, address, city, country in all system emails.
 */
export const getDisplayTitle = (property) => {
  if (!property || !property.title) return "Property";
  const t = property.title;
  if (typeof t === "string") return t;
  return t.en ?? t.ar ?? "Property";
};

export const getDisplayAddress = (property) => {
  if (!property || !property.address) return "—";
  const a = property.address;
  if (typeof a === "string") return a;
  return a.en ?? a.ar ?? "—";
};

export const getDisplayCity = (property) => {
  if (!property || !property.city) return "";
  const c = property.city;
  if (typeof c === "string") return c;
  return c.en ?? c.ar ?? "";
};

export const getDisplayCountry = (property) => {
  if (!property || !property.country) return "";
  const c = property.country;
  if (typeof c === "string") return c;
  return c.en ?? c.ar ?? "";
};

/**
 * Shared HOSTA Global email shell (same as property owner registration / contact).
 * @param {string} titleSubtitle - Subtitle under "HOSTA GLOBAL" in the header
 * @param {string} bodyHtml - Pre-built HTML for the main content (escape user content with escapeHtml)
 */
export const buildHostAEmailHtml = ({ titleSubtitle, bodyHtml }) => {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${COMPANY_NAME}</title>
</head>
<body style="margin:0; padding:0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #1D2A3B 0%, #2a3650 100%); padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #D5B577; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">HOSTA GLOBAL</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.85); font-size: 14px;">${titleSubtitle}</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #e8e8e8; text-align: center;">
              <p style="margin: 0; color: #888; font-size: 12px;">© ${new Date().getFullYear()} ${COMPANY_NAME}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

/** Escape user/property-supplied text for safe use in HTML (export for use in controllers). */
export function escapeHtml(text) {
  if (text == null) return "";
  const s = String(text);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Send email to property owner on every status/state change
 * @param {Object} property - populated property (owner with fullName, email)
 * @param {string} previousStatus - status before change
 * @param {string} newStatus - current status
 * @param {string} [nextAction] - optional next required action (e.g. "Approve or decline the draft contract", "Inspection scheduled - see details below")
 */
export const sendStatusChangeEmail = async (property, previousStatus, newStatus, nextAction = "") => {
  if (!property || !property.owner || !property.owner.email) return;
  try {
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return;
    const propTitle = getDisplayTitle(property);
    const refId = property.shortId || property._id?.toString() || "N/A";
    const propertyLink = getPropertyLink(property._id?.toString());
    const timestamp = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
    const statusLabel = (s) => (s || "").replace(/_/g, " ");
    const linkHtml = propertyLink
      ? `<p style="margin: 24px 0;"><a href="${propertyLink}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px;">View Property Details</a></p>
        <p style="color: #666; font-size: 14px;">Or copy this link: <a href="${propertyLink}" style="color: #D5B577;">${propertyLink}</a></p>`
      : "";
    const nextActionHtml = nextAction ? `<div style="background-color: #f8f9fa; border-left: 4px solid #D5B577; padding: 16px 20px; border-radius: 0 8px 8px 0; margin: 16px 0;"><strong>Next step:</strong> ${escapeHtml(nextAction)}</div>` : "";
    const bodyHtml = `
      <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Dear ${escapeHtml(property.owner.fullName || "Property Owner")},</p>
      <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Your property status has been updated.</p>
      <div style="background-color: #fafafa; border: 1px solid #e8e8e8; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 8px 0;"><strong>Property:</strong> ${escapeHtml(propTitle)}</p>
        <p style="margin: 8px 0;"><strong>Reference ID:</strong> ${escapeHtml(refId)}</p>
        <p style="margin: 8px 0;"><strong>Previous status:</strong> ${escapeHtml(statusLabel(previousStatus))}</p>
        <p style="margin: 8px 0;"><strong>New status:</strong> ${escapeHtml(statusLabel(newStatus))}</p>
        <p style="margin: 8px 0;"><strong>Updated:</strong> ${escapeHtml(timestamp)}</p>
      </div>
      ${nextActionHtml}
      ${linkHtml}
      <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>${COMPANY_NAME} Team</strong></p>
    `;
    const html = buildHostAEmailHtml({ titleSubtitle: "Property Status Update", bodyHtml });
    await transporter.sendMail({
      from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
      to: property.owner.email,
      subject: `Status Update: ${propTitle} - ${statusLabel(newStatus)}`,
      html,
    });
    console.log(`✅ Status change email sent to owner: ${property.owner.email}`);
  } catch (err) {
    console.error("Error sending status change email:", err);
  }
};

/**
 * Send notification email (for admin actions, approvals, rejections, etc.)
 * @param {Object} options - { to, subject, html, attachments?: Array<{filename, content, contentType?}> }
 */
export const sendNotificationEmail = async ({ to, subject, html, attachments }) => {
  try {
    // Validate email configuration
    if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
      throw new Error("Email credentials are not configured");
    }

    const mailOptions = {
      from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      html
    };
    if (attachments && attachments.length > 0) {
      mailOptions.attachments = attachments;
    }
    
    const info = await transporter.sendMail(mailOptions);
    console.log(`✅ Notification email sent to ${to}:`, info.messageId);
    return info;
  } catch (error) {
    console.error(`❌ Error sending notification email to ${to}:`, error);
    throw error;
  }
};

/** Inquiry type labels for display in emails */
const INQUIRY_LABELS = {
  general: "General Inquiry",
  booking: "Booking",
  property: "Property",
  partnership: "Partnership",
  support: "Support",
  other: "Other",
};

/**
 * Send contact form inquiry to super admin (email from env SUPER_ADMIN_EMAIL)
 * Professional HTML email with inquiry details.
 */
export const sendContactInquiryToAdmin = async (data) => {
  const to = process.env.SUPER_ADMIN_EMAIL;
  if (!to) {
    console.warn("⚠️ SUPER_ADMIN_EMAIL not set; skipping admin notification");
    return;
  }
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error("Email credentials are not configured");
  }
  const inquiryLabel = INQUIRY_LABELS[data.inquiryType] || data.inquiryType || "Inquiry";
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>New Contact Inquiry - HostA Global</title>
</head>
<body style="margin:0; padding:0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #1D2A3B 0%, #2a3650 100%); padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #D5B577; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">HOSTA GLOBAL</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.85); font-size: 14px;">New Contact Inquiry</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 20px; color: #333; font-size: 16px; line-height: 1.5;">Someone has submitted an inquiry through the Contact Us form. Details below:</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e8e8e8; border-radius: 8px; background-color: #fafafa;">
                <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Name</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B; font-weight: 600;">${escapeHtml(data.name)}</td></tr>
                <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Email</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8;"><a href="mailto:${escapeHtml(data.email)}" style="color: #D5B577; text-decoration: none;">${escapeHtml(data.email)}</a></td></tr>
                <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Phone</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(data.phone || '—')}</td></tr>
                <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Inquiry Type</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(inquiryLabel)}</td></tr>
                <tr><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #666; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Subject</td><td style="padding: 14px 18px; border-bottom: 1px solid #e8e8e8; color: #1D2A3B;">${escapeHtml(data.subject)}</td></tr>
                <tr><td style="padding: 14px 18px; color: #666; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; vertical-align: top;">Message</td><td style="padding: 14px 18px; color: #333; font-size: 15px; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(data.message)}</td></tr>
              </table>
              <p style="margin: 24px 0 0; color: #999; font-size: 13px;">Submitted at ${new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #e8e8e8; text-align: center;">
              <p style="margin: 0; color: #888; font-size: 12px;">HostA Global — Contact form notification</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  await transporter.sendMail({
    from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
    to,
    replyTo: data.email,
    subject: `[HostA Global] New inquiry: ${data.subject}`,
    html,
  });
  console.log("✅ Contact inquiry email sent to super admin");
};

/**
 * Send confirmation email to the user who submitted the contact form.
 */
export const sendContactConfirmationToUser = async (data) => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error("Email credentials are not configured");
  }
  const inquiryLabel = INQUIRY_LABELS[data.inquiryType] || data.inquiryType || "Inquiry";
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>We've received your inquiry - HostA Global</title>
</head>
<body style="margin:0; padding:0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #1D2A3B 0%, #2a3650 100%); padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #D5B577; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">HOSTA GLOBAL</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.85); font-size: 14px;">We've received your inquiry</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Hello ${escapeHtml(data.name)},</p>
              <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Thank you for reaching out. We have received your inquiry and will get back to you as soon as possible.</p>
              <div style="background-color: #f8f9fa; border-left: 4px solid #D5B577; padding: 16px 20px; border-radius: 0 8px 8px 0; margin: 24px 0;">
                <p style="margin: 0 0 8px; color: #666; font-size: 13px;">Subject</p>
                <p style="margin: 0; color: #1D2A3B; font-size: 16px; font-weight: 600;">${escapeHtml(data.subject)}</p>
                <p style="margin: 12px 0 0; color: #666; font-size: 13px;">Type: ${escapeHtml(inquiryLabel)}</p>
              </div>
              <p style="margin: 24px 0 0; color: #555; font-size: 15px; line-height: 1.6;">If you have any urgent questions, you can also contact us at <a href="mailto:support@hostaglobal.com" style="color: #D5B577; text-decoration: none;">support@hostaglobal.com</a> or call <strong>0120 425 2252</strong>.</p>
              <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>${COMPANY_NAME} Team</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #e8e8e8; text-align: center;">
              <p style="margin: 0; color: #888; font-size: 12px;">© ${new Date().getFullYear()} ${COMPANY_NAME}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  await transporter.sendMail({
    from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
    to: data.email,
    subject: `We've received your inquiry - ${COMPANY_NAME}`,
    html,
  });
  console.log("✅ Contact confirmation email sent to user:", data.email);
};

/**
 * Send professional HTML welcome email to property owner after registration.
 * Includes verification button and link in the same email (no separate verification email).
 */
export const sendPropertyOwnerWelcomeEmail = async (data) => {
  const { fullName, email, verificationToken } = data;
  if (!email) return;
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn("⚠️ Email credentials not configured; skipping property owner welcome email");
    return;
  }
  const baseUrl = (process.env.FRONTEND_URL || "").replace(/\/$/, "");
  const verifyUrl = verificationToken && baseUrl ? `${baseUrl}/verify-email/${verificationToken}` : "";
  const verificationBlock = verifyUrl
    ? `
              <p style="margin: 0 0 12px; color: #1D2A3B; font-size: 15px; line-height: 1.6;">Please verify your email to activate your account and log in to the dashboard.</p>
              <p style="margin: 0 0 20px;">
                <a href="${verifyUrl}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px;">Verify my email</a>
              </p>
              <p style="margin: 0 0 8px; color: #666; font-size: 13px;">Or copy and paste this link into your browser:</p>
              <p style="margin: 0; color: #1D2A3B; font-size: 13px; word-break: break-all;">${verifyUrl}</p>
              <p style="margin: 16px 0 0; color: #888; font-size: 12px;">This link will expire in 24 hours.</p>
  `
    : "";
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to ${COMPANY_NAME} - Property Owner</title>
</head>
<body style="margin:0; padding:0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #1D2A3B 0%, #2a3650 100%); padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #D5B577; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">HOSTA GLOBAL</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.85); font-size: 14px;">Welcome — Property Owner Registration</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Hello ${escapeHtml(fullName || "Property Owner")},</p>
              <p style="margin: 0 0 20px; color: #555; font-size: 16px; line-height: 1.6;">Thank you for registering as a property owner with ${COMPANY_NAME}. We are pleased to have you on board.</p>
              <div style="background-color: #f8f9fa; border-left: 4px solid #D5B577; padding: 16px 20px; border-radius: 0 8px 8px 0; margin: 24px 0;">
                <p style="margin: 0 0 8px; color: #666; font-size: 13px;">Next steps</p>
                ${verificationBlock}
                <p style="margin: 16px 0 0; color: #555; font-size: 14px;">Once your account is verified and approved, you can submit properties and manage your listings from your dashboard.</p>
              </div>
              <p style="margin: 24px 0 0; color: #555; font-size: 15px; line-height: 1.6;">If you have any questions, contact us at <a href="mailto:support@hostaglobal.com" style="color: #D5B577; text-decoration: none;">support@hostaglobal.com</a> or call <strong>0120 425 2252</strong>.</p>
              <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>${COMPANY_NAME} Team</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #e8e8e8; text-align: center;">
              <p style="margin: 0; color: #888; font-size: 12px;">© ${new Date().getFullYear()} ${COMPANY_NAME}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  await transporter.sendMail({
    from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: `Welcome to ${COMPANY_NAME} — Property Owner Registration`,
    html,
  });
  console.log("✅ Property owner welcome email sent to:", email);
};

/**
 * Send professional HTML verification email for property owner (e.g. on resend).
 */
export const sendPropertyOwnerVerificationEmail = async (email, token, fullName) => {
  if (!email || !token) return;
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return;
  const baseUrl = (process.env.FRONTEND_URL || "").replace(/\/$/, "");
  const verifyUrl = baseUrl ? `${baseUrl}/verify-email/${token}` : "";
  if (!verifyUrl) return;
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email - ${COMPANY_NAME}</title>
</head>
<body style="margin:0; padding:0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #1D2A3B 0%, #2a3650 100%); padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #D5B577; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">HOSTA GLOBAL</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.85); font-size: 14px;">Verify your email</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Hello ${escapeHtml(fullName || "Property Owner")},</p>
              <p style="margin: 0 0 24px; color: #555; font-size: 16px; line-height: 1.6;">Please verify your email to activate your account and log in to the dashboard.</p>
              <p style="margin: 0 0 20px;">
                <a href="${verifyUrl}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px;">Verify my email</a>
              </p>
              <p style="margin: 0 0 8px; color: #666; font-size: 13px;">Or copy and paste this link into your browser:</p>
              <p style="margin: 0; color: #1D2A3B; font-size: 13px; word-break: break-all;">${verifyUrl}</p>
              <p style="margin: 16px 0 0; color: #888; font-size: 12px;">This link will expire in 24 hours.</p>
              <p style="margin: 24px 0 0; color: #555; font-size: 15px;">If you have any questions, contact us at <a href="mailto:support@hostaglobal.com" style="color: #D5B577; text-decoration: none;">support@hostaglobal.com</a> or call <strong>0120 425 2252</strong>.</p>
              <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>${COMPANY_NAME} Team</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #e8e8e8; text-align: center;">
              <p style="margin: 0; color: #888; font-size: 12px;">© ${new Date().getFullYear()} ${COMPANY_NAME}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  await transporter.sendMail({
    from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: `Verify your email - ${COMPANY_NAME}`,
    html,
  });
  console.log("✅ Property owner verification email sent to:", email);
};

/**
 * Send professional HTML verification email for client (registration / sign up).
 * Same style as property owner: HostA Global header, Verify button and link.
 */
export const sendClientVerificationEmail = async (email, token, fullName) => {
  if (!email || !token) return;
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error("Email credentials are not configured");
  }
  const baseUrl = (process.env.FRONTEND_URL || "").replace(/\/$/, "");
  const verifyUrl = baseUrl ? `${baseUrl}/verify-email/${token}` : "";
  if (!verifyUrl) throw new Error("FRONTEND_URL is not configured");
  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email - ${COMPANY_NAME}</title>
</head>
<body style="margin:0; padding:0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f5f5f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f5f5f5; padding: 24px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.08);">
          <tr>
            <td style="background: linear-gradient(135deg, #1D2A3B 0%, #2a3650 100%); padding: 28px 32px; text-align: center;">
              <h1 style="margin: 0; color: #D5B577; font-size: 24px; font-weight: 700; letter-spacing: 0.5px;">HOSTA GLOBAL</h1>
              <p style="margin: 8px 0 0; color: rgba(255,255,255,0.85); font-size: 14px;">Verify your email</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 16px; color: #333; font-size: 18px; font-weight: 600;">Hello ${escapeHtml(fullName || "Guest")},</p>
              <p style="margin: 0 0 24px; color: #555; font-size: 16px; line-height: 1.6;">Thank you for signing up. Please verify your email to activate your account and sign in.</p>
              <p style="margin: 0 0 20px;">
                <a href="${verifyUrl}" style="display: inline-block; background-color: #D5B577; color: #1D2A3B; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 16px;">Verify my email</a>
              </p>
              <p style="margin: 0 0 8px; color: #666; font-size: 13px;">Or copy and paste this link into your browser:</p>
              <p style="margin: 0; color: #1D2A3B; font-size: 13px; word-break: break-all;">${verifyUrl}</p>
              <p style="margin: 16px 0 0; color: #888; font-size: 12px;">This link will expire in 24 hours.</p>
              <p style="margin: 24px 0 0; color: #555; font-size: 15px;">If you have any questions, contact us at <a href="mailto:support@hostaglobal.com" style="color: #D5B577; text-decoration: none;">support@hostaglobal.com</a> or call <strong>0120 425 2252</strong>.</p>
              <p style="margin: 28px 0 0; color: #333; font-size: 16px;">Best regards,<br><strong>${COMPANY_NAME} Team</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #fafafa; border-top: 1px solid #e8e8e8; text-align: center;">
              <p style="margin: 0; color: #888; font-size: 12px;">© ${new Date().getFullYear()} ${COMPANY_NAME}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
  await transporter.sendMail({
    from: `"${COMPANY_NAME}" <${process.env.EMAIL_USER}>`,
    to: email,
    subject: `Verify your email - ${COMPANY_NAME}`,
    html,
  });
  console.log("✅ Client verification email sent to:", email);
};
