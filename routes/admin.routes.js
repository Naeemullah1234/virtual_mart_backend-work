const express = require("express");
const router = express.Router();
const { adminProtect } = require("../middleware/adminAuth.middleware");
const {adminLoginLimiter,adminPasswordResetLimiter,adminPasswordVerificationLimiter,
  adminBackupCodeLimiter, adminTotpSetupLimiter,adminRefreshTokenLimiter,adminRegistrationLimiter,} = require("../middleware/adminRateLimiters");
const { adminTotpEnrollmentProtect } = require("../middleware/adminTotpEnrollment.middleware");


const { createAdmin,verifyAdminOTP,verifyAdminApprovalOTP,resendAdminOTP,loginAdmin,refreshAdminToken,getAdminProfile,verifyAdminTOTPLogin,setupCreatedAdminTOTP,resendAdminApprovalOTP,
    logoutAdmin,forgotAdminPassword,verifyForgotPasswordOTP,resetAdminPassword,resetAdminSetupForDevelopment,setupAdminBackupCodes,setupFirstAdminTOTP,verifyCreatedAdminTOTP,
  verifyFirstAdminTOTPSetup,resendForgotPasswordOTP,getCurrentAdmin,changeAdminPassword,verifyFirstAdminOTP,resendFirstAdminOTP,setupAdminTOTP, verifyAdminTOTPSetup,
    requestAdminDeletion,approveAdminDeletion,} = require("../controllers/admin.controller");
  const {getDashboardOverview,getSalesReport,getPendingOrders,getCancelledOrders,
    getLowStockProducts,getTopSellingProducts,getOrderStatusReport,} = require("../controllers/dashboard.controller");


// First Admin - Public registration
router.post("/", adminRegistrationLimiter, createAdmin);
router.post("/verify-first-admin-otp", adminPasswordVerificationLimiter, verifyFirstAdminOTP);
router.post("/resend-first-admin-otp", adminPasswordResetLimiter, resendFirstAdminOTP);
router.post("/setup-first-admin-totp", adminTotpSetupLimiter, setupFirstAdminTOTP);
router.post("/verify-first-admin-totp", adminTotpSetupLimiter, verifyFirstAdminTOTPSetup);

// Second Admin onward - Protected registration
router.post("/create-admin", adminProtect,adminRegistrationLimiter, createAdmin);
router.post("/verify-admin-otp", adminProtect,adminPasswordVerificationLimiter,verifyAdminOTP);
router.post("/verify-admin-approval-otp",adminProtect,adminPasswordVerificationLimiter,verifyAdminApprovalOTP);
router.post("/resend-admin-otp",adminProtect,adminPasswordResetLimiter,resendAdminOTP);
router.post("/resend-admin-approval-otp",adminProtect,adminPasswordResetLimiter,resendAdminApprovalOTP);

// New Admin Authenticator enrollment
router.post("/setup-created-admin-totp", adminTotpSetupLimiter, setupCreatedAdminTOTP);
router.post("/verify-created-admin-totp", adminTotpSetupLimiter, verifyCreatedAdminTOTP);

// Login and token management
router.post("/login", adminLoginLimiter, loginAdmin);
router.post("/verify-totp-login", adminLoginLimiter, verifyAdminTOTPLogin);
router.post("/refresh-token", adminRefreshTokenLimiter, refreshAdminToken);

// Profile and account
router.get("/profile", adminProtect, getAdminProfile);
router.get("/me", adminProtect, getCurrentAdmin);
router.post("/logout", adminProtect, logoutAdmin);
router.put("/change-password",adminProtect,adminPasswordVerificationLimiter,changeAdminPassword);

// Admin Deletion
router.post("/request-deletion", adminProtect, requestAdminDeletion);
router.post("/approve-deletion", adminProtect, approveAdminDeletion);


// Admin Authenticator 2FA
router.post("/setup-totp", adminTotpEnrollmentProtect, adminTotpSetupLimiter, setupAdminTOTP);
router.post("/verify-totp-setup", adminTotpEnrollmentProtect, adminTotpSetupLimiter, verifyAdminTOTPSetup);
router.post("/setup-backup-codes",adminProtect,adminBackupCodeLimiter,setupAdminBackupCodes);

// Forgot password
 router.post("/forgot-password", adminPasswordResetLimiter, forgotAdminPassword);
// router.post(
//   "/forgot-password",
//   (req, res, next) => {
//     console.log("FORGOT PASSWORD BODY:", req.body);
//     next();
//   },
//   adminPasswordResetLimiter,
//   forgotAdminPassword
// );
router.post("/verify-forgot-password-otp", adminPasswordVerificationLimiter, verifyForgotPasswordOTP);
router.post("/reset-password", adminPasswordVerificationLimiter, resetAdminPassword);
router.post("/resend-forgot-password-otp", adminPasswordResetLimiter, resendForgotPasswordOTP);

// Dashboard
router.get("/dashboard", adminProtect, getDashboardOverview);
router.get("/sales-report", adminProtect, getSalesReport);
router.get("/pending-orders", adminProtect, getPendingOrders);
router.get("/cancelled-orders", adminProtect, getCancelledOrders);
router.get("/low-stock", adminProtect, getLowStockProducts);
router.get("/top-selling-products", adminProtect, getTopSellingProducts);
router.get("/order-status-report", adminProtect, getOrderStatusReport);

// DEVELOPMENT ONLY - REMOVE BEFORE PRODUCTION
if (process.env.NODE_ENV === "development") {
  router.post("/development/reset-admin-setup", resetAdminSetupForDevelopment);
}
// END DEVELOPMENT ONLY


module.exports = router;