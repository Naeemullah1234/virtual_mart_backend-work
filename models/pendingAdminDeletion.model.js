const mongoose = require("mongoose");

const pendingAdminDeletionSchema = new mongoose.Schema(
  {
    // Admin account jisay delete karna hai
    targetAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
    },

    // Admin jis ne deletion request ki
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
    },

    // Super Admin approval OTP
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

    // Super Admin TOTP verification
    approvalTotpAttempts: {
      type: Number,
      default: 0,
    },

    approvalVerifiedAt: {
      type: Date,
      default: null,
    },

    approvalTotpVerifiedAt: {
      type: Date,
      default: null,
    },

    // Deletion request status
    status: {
      type: String,
      enum: ["pending", "approved", "completed", "rejected", "expired"],
      default: "pending",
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

// Automatically remove expired deletion requests
pendingAdminDeletionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

module.exports = mongoose.model(
  "PendingAdminDeletion",
  pendingAdminDeletionSchema
);