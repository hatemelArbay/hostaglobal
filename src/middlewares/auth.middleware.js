import jwt from "jsonwebtoken";
import User from "../models/User.js";
import Client from "../models/Client.js";
import PropertyOwner from "../models/PropertyOwner.js";

const authMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const token = authHeader.split(" ")[1];

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Check token type to determine which model to query
    if (decoded.type === "client") {
      const client = await Client.findById(decoded.id);
      
      if (!client) {
        return res.status(401).json({ message: "Client not found" });
      }

      if (!client.isActive) {
        return res.status(403).json({ message: "Account deactivated" });
      }

      req.user = {
        id: client._id,
        type: "client"
      };

      return next();
    }

    // For users with roles, check User table first
    let user = await User.findById(decoded.id).populate("role");

    // If not found in User table, check PropertyOwner table
    if (!user) {
      const propertyOwner = await PropertyOwner.findById(decoded.id).populate("role");
      
      if (propertyOwner) {
        req.user = {
          id: propertyOwner._id,
          role: propertyOwner.role.name,
          type: "property_owner"
        };
        return next();
      }
    }

    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }

    req.user = {
      id: user._id,
      role: user.role.name,
      type: "user"
    };

    next();
  } catch (error) {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
};

export default authMiddleware;
