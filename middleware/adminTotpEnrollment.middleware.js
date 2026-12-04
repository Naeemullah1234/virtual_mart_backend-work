const jwt = require("jsonwebtoken");
const Admin = require("../models/admin.model");

const adminTotpEnrollmentProtect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Enrollment token required.",
      });
    }

    const token = authHeader.split(" ")[1];

    const decoded = jwt.verify(
      token,
      process.env.ADMIN_TOTP_CHALLENGE_SECRET
    );

    if (
      decoded.role !== "admin" ||
      decoded.purpose !== "admin-totp-enrollment" ||
      !decoded.id
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid enrollment token.",
      });
    }

    const admin = await Admin.findById(decoded.id)
      .select("+totpSecret");

    if (!admin || !admin.isVerified || admin.isBlocked) {
      return res.status(401).json({
        success: false,
        message: "Admin verification failed.",
      });
    }

    if (admin.isTotpEnabled) {
      return res.status(400).json({
        success: false,
        message: "Authenticator is already enabled.",
      });
    }

    req.admin = admin;
    next();

  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired enrollment token.",
    });
  }
};

module.exports = { adminTotpEnrollmentProtect };