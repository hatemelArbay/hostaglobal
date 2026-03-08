const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !req.user.role) {
      return res.status(403).json({ message: "Access denied" });
    }

    const userRole = req.user.role;

    // Super Admin has access to everything (handle both "Super_Admin" and "Super Admin")
    if (userRole === "Super_Admin" || userRole === "Super Admin") {
      return next();
    }

    // Normalize role names for comparison (handle case variations)
    const normalizedUserRole = String(userRole).trim();
    const normalizedAllowedRoles = allowedRoles.map(role => String(role).trim());

    // Check if user role is in allowed roles
    const hasAccess = normalizedAllowedRoles.some(allowedRole => {
      const normalizedAllowed = String(allowedRole).trim();
      return normalizedUserRole === normalizedAllowed || 
             normalizedUserRole.toLowerCase() === normalizedAllowed.toLowerCase();
    });

    if (!hasAccess) {
      console.log("🔴 Authorization failed:", {
        userRole: normalizedUserRole,
        allowedRoles: normalizedAllowedRoles,
        userEmail: req.user.email,
        path: req.path,
        method: req.method
      });
      return res.status(403).json({ 
        message: "Forbidden: You do not have permission",
        userRole: normalizedUserRole,
        allowedRoles: normalizedAllowedRoles
      });
    }

    next();
  };
};

export default authorize;
