import { sendContactInquiryToAdmin, sendContactConfirmationToUser } from "../../utils/email.js";

/**
 * POST /api/contact
 * Submit contact form: send inquiry to super admin (SUPER_ADMIN_EMAIL from env) and confirmation to user.
 */
export const submitContact = async (req, res) => {
  try {
    const { name, email, phone, inquiryType, subject, message } = req.body;

    if (!name || typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ success: false, message: "Name is required" });
    }
    if (!email || typeof email !== "string" || !email.trim()) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return res.status(400).json({ success: false, message: "Invalid email address" });
    }
    if (!subject || typeof subject !== "string" || !subject.trim()) {
      return res.status(400).json({ success: false, message: "Subject is required" });
    }
    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ success: false, message: "Message is required" });
    }

    const data = {
      name: name.trim(),
      email: email.trim(),
      phone: phone != null ? String(phone).trim() : "",
      inquiryType: inquiryType || "general",
      subject: subject.trim(),
      message: message.trim(),
    };

    // Send confirmation to user first (so they get immediate feedback)
    await sendContactConfirmationToUser(data);

    // Notify super admin (SUPER_ADMIN_EMAIL from .env); skip if not set
    await sendContactInquiryToAdmin(data);

    return res.status(200).json({
      success: true,
      message: "Your inquiry has been received. We will get back to you soon.",
    });
  } catch (error) {
    console.error("Contact form submission error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to submit inquiry. Please try again later.",
    });
  }
};
