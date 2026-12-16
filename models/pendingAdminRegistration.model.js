const mongoose = require("mongoose");

const pendingAdminRegistrationSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
    },

    lastName: {
      type: String,
      required: true,
      trim: true,
    },

    

    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      unique: true,
    },

    phone: {
  type: String,
  required: true,
  trim: true,
  unique: true,
},

    password: {
      type: String,
      required: true,
    },

    avatar: {
      type: String,
      default: "",
    },

    createdBy: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "Admin",
  default: null,
},
registrationType: {
  type: String,
  enum: ["firstAdmin", "adminCreated"],
  required: true,
},

    otpHash: {
      type: String,
      required: true,
    },

    otpExpiresAt: {
      type: Date,
      required: true,
    },

    otpAttempts: {
      type: Number,
      default: 0,
    },

    otpResendAvailableAt: {
      type: Date,
      default: null,
    },

    approvalOtpHash: {
  type: String,
  default: null,
},

approvalOtpExpiresAt: {
  type: Date,
  default: null,
},

approvalOtpAttempts: {
  type: Number,
  default: 0,
},

approvalTotpAttempts: {
  type: Number,
  default: 0,
},

approvalOtpResendAvailableAt: {
  type: Date,
  default: null,
},

approvalVerifiedAt: {
  type: Date,
  default: null,
},

emailOtpVerifiedAt: {
  type: Date,
  default: null,
},

totpSecretEncrypted: {
  type: String,
  default: null,
  select: false,
},

totpVerifiedAt: {
  type: Date,
  default: null,
},
totpEnrollmentChallengeId: {
  type: String,
  default: null,
  select: false,
},
totpAttempts: {
  type: Number,
  default: 0,
},
lastTotpStep: {
  type: Number,
  default: 0,
},

approvalTotpVerifiedAt: {
  type: Date,
  default: null,
},

    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

pendingAdminRegistrationSchema.index(
  { firstName: 1, lastName: 1 },
  {
    unique: true,
    collation: { locale: "en", strength: 2 },
  }
);

pendingAdminRegistrationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

module.exports = mongoose.model(
  "PendingAdminRegistration",
  pendingAdminRegistrationSchema
);