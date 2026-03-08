import User from "../../models/User.js";
import PropertyOwner from "../../models/PropertyOwner.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import generateToken from "../../utils/generateToken.js";
import Role from "../../models/Role.js";
import { sendVerificationEmail, sendPasswordResetEmail } from "../../utils/email.js";

import { ROLES_REQUIRING_EMAIL_VERIFICATION } from "../../constants/verfiedRoles.js";

export const loginUser = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required" });
    }

    // LOGIN FLOW: Check PropertyOwner first, then User, then Client.
    // Property owners must be checked first so that if an email exists in both
    // PropertyOwner and User tables, the user logs in as property owner (dashboard for owners).
    const propertyOwner = await PropertyOwner.findOne({ email }).populate("role");
    if (propertyOwner) {
        // Check account status FIRST (before password) to give proper feedback
        // Normalize status for comparison (handle case variations)
        const accountStatus = propertyOwner.status ? String(propertyOwner.status).trim() : null;
        
        console.log("Property Owner Login Attempt:", {
          email,
          status: accountStatus,
          emailVerified: propertyOwner.emailVerified
        });
        
        // Check if email is verified
        if (!propertyOwner.emailVerified) {
          return res.status(403).json({
            message: "Please verify your email before logging in. Check your inbox for the verification link."
          });
        }

        // Check if account is active/pending/rejected/suspended
        // Compare with normalized status values (case-insensitive)
        if (accountStatus && accountStatus.toLowerCase() !== "active") {
          const statusMessages = {
            "pending": "Your account is pending approval. Please wait for admin approval before logging in.",
            "suspended": "Your account has been suspended. Please contact support for assistance.",
            "rejected": "Your account has been rejected. Please contact support for assistance."
          };
          
          // Use status message if available, otherwise use generic message
          const statusKey = accountStatus.toLowerCase();
          const statusMessage = statusMessages[statusKey] || 
            `Your account is ${accountStatus}. Please contact support for assistance.`;
          
          console.log("Returning status message:", statusMessage);
          return res.status(403).json({
            message: statusMessage,
            status: accountStatus
          });
        }

        // Check password for property owner (only if account is active)
        const isMatch = await bcrypt.compare(password, propertyOwner.password);
        if (!isMatch) {
          console.log("Password mismatch for property owner");
          return res.status(401).json({ message: "Invalid email or password" });
        }

        // Generate token for property owner
        const token = generateToken(propertyOwner);

        return res.status(200).json({
          token,
          user: {
            id: propertyOwner._id,
            fullName: propertyOwner.fullName,
            email: propertyOwner.email,
            role: propertyOwner.role.name,
            phone: propertyOwner.phone,
            status: propertyOwner.status
          }
        });
    }

    // Step 2: If not a property owner, try User table (Admin, Operations, Check-In/Check-Out Agent, etc.)
    const user = await User.findOne({ email }).populate("role");
    if (!user) {
      // Step 3: If not in User table, check Client and reject (clients use client portal)
      const Client = (await import("../../models/Client.js")).default;
      const client = await Client.findOne({ email: email.toLowerCase() });
      if (client) {
        return res.status(403).json({
          message: "Client accounts cannot access the administration dashboard. This dashboard is for administrators, operations staff, and property owners only. Please use the client portal to access your account."
        });
      }
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // User found in User table — proceed with staff login
    // 🔐 Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    // ✅ Email verification ONLY for specific roles
    if (
      ROLES_REQUIRING_EMAIL_VERIFICATION.includes(user.role.name) &&
      !user.emailVerified
    ) {
      return res.status(403).json({
        message: "Please verify your email before logging in"
      });
    }

    // 🔒 Account status
    if (!user.isActive) {
      return res.status(403).json({ message: "Account disabled" });
    }

    const token = generateToken(user);

    res.status(200).json({
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role.name
      }
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Login failed" });
  }
};


// Client registration has been moved to /api/clients/register
// This endpoint is kept for backward compatibility but redirects to client registration
export const registerClient = async (req, res) => {
  return res.status(400).json({ 
    message: "Client registration has been moved. Please use /api/clients/register endpoint." 
  });
};

export const verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;
    console.log(token);

    if (!token) {
      return res.status(400).json({ message: "Verification token is required" });
    }

    const user = await User.findOne({
      emailVerificationToken: token,
      emailVerificationTokenExpires: { $gt: Date.now() }
    });
   
    if (!user) {
      return res.status(400).json({ 
        message: "Invalid or expired verification token" 
      });
    }

    // Mark email as verified
    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationTokenExpires = undefined;
    await user.save();

    res.status(200).json({
      message: "Email verified successfully. You can now log in."
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Email verification failed" });
  }
};

/**
 * Forgot password: find user by email (User or PropertyOwner), generate token, send reset link.
 * Always returns 200 with same message to avoid leaking whether email exists.
 */
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== "string") {
      return res.status(400).json({ message: "Email is required" });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const token = crypto.randomBytes(32).toString("hex");
    const expires = Date.now() + 60 * 60 * 1000; // 1 hour

    // Check PropertyOwner first (dashboard login can be owner or staff)
    const propertyOwner = await PropertyOwner.findOne({ email: normalizedEmail });
    if (propertyOwner) {
      propertyOwner.passwordResetToken = token;
      propertyOwner.passwordResetExpires = new Date(expires);
      await propertyOwner.save();
      try {
        await sendPasswordResetEmail(
          propertyOwner.email,
          token,
          propertyOwner.fullName || "User"
        );
      } catch (mailErr) {
        console.error("Forgot password email error:", mailErr);
        propertyOwner.passwordResetToken = undefined;
        propertyOwner.passwordResetExpires = undefined;
        await propertyOwner.save();
        return res.status(500).json({
          message: "Failed to send reset email. Please try again later.",
        });
      }
      return res.status(200).json({
        message: "If an account exists with this email, you will receive a password reset link shortly.",
      });
    }

    // Check User (staff)
    const user = await User.findOne({ email: normalizedEmail });
    if (user) {
      user.passwordResetToken = token;
      user.passwordResetExpires = new Date(expires);
      await user.save();
      try {
        await sendPasswordResetEmail(user.email, token, user.fullName || "User");
      } catch (mailErr) {
        console.error("Forgot password email error:", mailErr);
        user.passwordResetToken = undefined;
        user.passwordResetExpires = undefined;
        await user.save();
        return res.status(500).json({
          message: "Failed to send reset email. Please try again later.",
        });
      }
    }

    // Always same response whether found or not (security)
    res.status(200).json({
      message: "If an account exists with this email, you will receive a password reset link shortly.",
    });
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(500).json({ message: "Something went wrong. Please try again later." });
  }
};

/**
 * Reset password with token from email link.
 */
export const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) {
      return res.status(400).json({
        message: "Token and new password are required",
      });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({
        message: "New password must be at least 6 characters long",
      });
    }

    const now = Date.now();

    // Try PropertyOwner
    const propertyOwner = await PropertyOwner.findOne({
      passwordResetToken: token,
      passwordResetExpires: { $gt: now },
    });
    if (propertyOwner) {
      propertyOwner.password = await bcrypt.hash(newPassword, 10);
      propertyOwner.passwordResetToken = undefined;
      propertyOwner.passwordResetExpires = undefined;
      await propertyOwner.save();
      return res.status(200).json({
        message: "Password reset successfully. You can now sign in with your new password.",
      });
    }

    // Try User (staff)
    const user = await User.findOne({
      passwordResetToken: token,
      passwordResetExpires: { $gt: now },
    });
    if (user) {
      user.password = await bcrypt.hash(newPassword, 12);
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save();
      return res.status(200).json({
        message: "Password reset successfully. You can now sign in with your new password.",
      });
    }

    res.status(400).json({
      message: "Invalid or expired reset link. Please request a new password reset.",
    });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ message: "Failed to reset password. Please try again." });
  }
};

