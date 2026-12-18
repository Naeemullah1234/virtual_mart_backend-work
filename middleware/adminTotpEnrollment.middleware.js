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

    if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  throw new Error("ADMIN_TOTP_CHALLENGE_SECRET is not configured.");
}

   const decoded = jwt.verify(
  token,
  process.env.ADMIN_TOTP_CHALLENGE_SECRET,
  { algorithms: ["HS256"] }
);

    if (
  decoded.role !== "admin" ||
  decoded.purpose !== "admin-totp-enrollment" ||
  !decoded.id ||
  typeof decoded.challengeId !== "string" ||
  !Number.isInteger(decoded.exp) ||
  decoded.exp <= Math.floor(Date.now() / 1000)
) {
      return res.status(401).json({
        success: false,
        message: "Invalid enrollment token.",
      });
    }

    const admin = await Admin.findById(decoded.id)
  .select("+totpSecret +totpEnrollmentChallengeId +totpSetupAttempts");

    if (!admin || !admin.isVerified || admin.isBlocked) {
      return res.status(401).json({
        success: false,
        message: "Admin verification failed.",
      });
    }

    if (admin.totpEnrollmentChallengeId !== decoded.challengeId) {
  return res.status(401).json({
    success: false,
    message: "Enrollment session expired. Please login again.",
  });
}

    if (admin.isTotpEnabled || admin.totpSetupAttempts >= 3) {
  return res.status(401).json({
    success: false,
    message: "Authenticator setup expired. Please login again.",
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