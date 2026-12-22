const mongoose = require("mongoose");

const adminSchema = new mongoose.Schema(
  {
    firstName: { type: String,required: true,trim: true,},

    lastName: {type: String,required: true,trim: true,},

    email: {type: String,required: true,unique: true,lowercase: true, trim: true,},

    phone: {type: String,required: true,unique: true,trim: true,},

    password: {type: String,required: true,},

    avatar: {type: String,default: "",},

    role: {type: String,default: "admin", enum: ["admin"], },

    isVerified: {type: Boolean, default: false,},

    otp: {type: String, default: null, select: false,},
    
    otpAttempts: {type: Number,default: 0,},

    otpExpiresAt: { type: Date, default: null,},

    otpPurpose: {type: String,enum: ["forgotPassword", "forgotPasswordVerified"],default: null,},

    otpResendAvailableAt: {type: Date,default: null,},

    isBlocked: {type: Boolean,default: false,},

    loginFailedAttempts: {type: Number,default: 0,},

     loginFailureWindowStartedAt: {type: Date,default: null,},

    loginLockedUntil: {type: Date,default: null,},

   refreshToken: {type: String,default: "",select: false,},

    tokenVersion: {type: Number,default: 0,},

    resetToken: {type: String,default: null,select: false,},

    resetTokenExpiresAt: {type: Date,default: null,select: false,},

    totpSecret: {type: String,default: null,select: false,},

     isTotpEnabled: {type: Boolean,default: false,},

     totpEnabledAt: {type: Date,default: null,},

    backupCodes: {type: [String],default: [],select: false,},

    lastLogin: {type: Date, default: null,},

    lastTotpLoginStep: {type: Number,default: -1,select: false,},

    lastTotpApprovalStep: {type: Number,default: -1,select: false,},
     
    sessionExpiresAt: {type: Date,default: null,},

     totpChallengeId: {type: String,default: null,select: false,},

     totpChallengeAttempts: {type: Number,default: 0,select: false,},

     totpSetupAttempts: {type: Number,default: 0,select: false,},

     totpEnrollmentChallengeId: {type: String,default: null,select: false,},

     resetTransactionId: { type: String,default: null,select: false,},

    resetTransactionStatus: {type: String,enum: ["INITIATED","FIRST_TOTP_VERIFIED",
    "EMAIL_OTP_SENT","EMAIL_OTP_VERIFIED","SECOND_TOTP_VERIFIED","PASSWORD_RESET_ALLOWED",
    "COMPLETED","EXPIRED","INVALIDATED",null,],default: null,},

    resetTransactionExpiresAt: {type: Date,default: null,},

     resetTransactionAttempts: {type: Number,default: 0,},
 },
 

   { timestamps: true,},
);

  
 adminSchema.index(
  { firstName: 1, lastName: 1 },
  {
    unique: true,
    collation: { locale: "en", strength: 2 },
  }
);


module.exports = mongoose.model("Admin", adminSchema);