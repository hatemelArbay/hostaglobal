import jwt from "jsonwebtoken";

const generateToken = (user) => {
  // Handle users with roles (User, PropertyOwner)
  if (user.role && user.role.name) {
    return jwt.sign(
      {
        id: user._id,
        role: user.role.name,
        type: "user"
      },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );
  }
  
  // Handle clients (no role)
  return jwt.sign(
    {
      id: user._id,
      type: "client"
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
};

export default generateToken;
