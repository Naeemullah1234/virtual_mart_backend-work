const express = require("express");
const router = express.Router();
const { adminProtect } = require("../middleware/adminAuth.middleware");


const { createAdmin,verifyAdminOTP,resendAdminOTP,loginAdmin,refreshAdminToken,getAdminProfile,
    logoutAdmin,forgotAdminPassword,verifyForgotPasswordOTP,resetAdminPassword,
    resendForgotPasswordOTP,getCurrentAdmin,changeAdminPassword} = require("../controllers/admin.controller");
  const {getDashboardOverview,getSalesReport,getPendingOrders,getCancelledOrders,
    getLowStockProducts,getTopSellingProducts,getOrderStatusReport} = require("../controllers/dashboard.controller");


router.post("/", createAdmin);

// First Admin - Public registration verification
router.post("/verify-first-admin-otp", verifyFirstAdminOTP);

// Second Admin onward - Only authenticated Admin
router.post("/verify-admin-otp",adminProtect,verifyAdminOTP);

router.post("/resend-otp", resendAdminOTP);

router.post("/login", loginAdmin);

router.post("/refresh-token", refreshAdminToken);

router.get("/profile", adminProtect, getAdminProfile);

router.post("/logout", adminProtect, logoutAdmin);

router.post("/forgot-password",forgotAdminPassword);

router.post("/verify-forgot-password-otp",verifyForgotPasswordOTP);

router.post("/reset-password",resetAdminPassword);

router.post("/resend-forgot-password-otp",resendForgotPasswordOTP);

router.get("/me",adminProtect,getCurrentAdmin);

router.put( "/change-password",adminProtect,changeAdminPassword);

router.get("/dashboard", adminProtect, getDashboardOverview);

router.get("/sales-report", adminProtect, getSalesReport);

router.get("/pending-orders", adminProtect, getPendingOrders);

router.get("/cancelled-orders", adminProtect, getCancelledOrders);

router.get("/low-stock", adminProtect, getLowStockProducts);

router.get("/top-selling-products",adminProtect,getTopSellingProducts);

router.get("/order-status-report",adminProtect,getOrderStatusReport);

module.exports = router;