const Admin = require("../models/admin.model");
const jwt = require("jsonwebtoken");

const adminProtect = async (req, res, next) => {
  try {

    let token;


    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer ")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }


    if (!token) {
      return res.status(401).json({ success: false, message: "Access Denied. No Token Provided.",});}

      if (!process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET is not configured.");
}



   const decoded = jwt.verify(
  token,
  process.env.JWT_SECRET,
  { algorithms: ["HS256"] }
);

  

    if (!decoded.id) {
      return res.status(401).json({ success: false, message: "Invalid Admin Token.", });}


    if (decoded.role !== "admin") {
      return res.status(403).json({ success: false, message: "Access Denied. Admin access required.",});}


    const admin = await Admin.findById(decoded.id)
  .select(
    "firstName lastName email phone avatar role isVerified isBlocked isTotpEnabled lastLogin tokenVersion sessionExpiresAt"
  );
  
if (!admin || admin.role !== "admin") {
  return res.status(401).json({
    success: false,
    message: "Admin not found or invalid role.",
  });
}


   if (!admin.isVerified || !admin.isTotpEnabled) {
  return res.status(403).json({
    success: false,
    message: "Admin email verification and Authenticator 2FA are required.",
  });
}


    if (admin.isBlocked) {
      return res.status(403).json({ success: false, message: "Admin account is blocked.", });}


      // --------------------------------
// Token Version Check
// --------------------------------


    if (
  !Number.isInteger(decoded.tokenVersion) ||
  decoded.tokenVersion !== admin.tokenVersion
) {
  return res.status(401).json({
    success: false,
    message: "Session expired. Please login again.",
    code: "SESSION_EXPIRED",
  });
}

   // Absolute 12-hour session expiry check
if (
  !admin.sessionExpiresAt ||
  admin.sessionExpiresAt.getTime() <= Date.now() ||
  decoded.sessionExpiresAt !== admin.sessionExpiresAt.getTime()
) {
  return res.status(401).json({
    success: false,
    message: "Admin session expired. Please login again.",
    code: "SESSION_EXPIRED",
  });
}

   req.admin = admin;


    next();

  } catch (error) {

  console.log("ADMIN AUTH ERROR:", error);

  if (error.name === "TokenExpiredError") {
    return res.status(401).json({
      success: false,
      message: "Access token expired. Please refresh your token.",
      code: "ACCESS_TOKEN_EXPIRED",
    });
  }

  if (error.name === "JsonWebTokenError") {
    return res.status(401).json({
      success: false,
      message: "Invalid access token.",
      code: "INVALID_ACCESS_TOKEN",
    });
  }

  return res.status(401).json({
    success: false,
    message: "Authentication failed.",
  });
}};

module.exports = {adminProtect,};