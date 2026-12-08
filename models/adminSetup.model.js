const mongoose = require("mongoose");

const adminSetupSchema = new mongoose.Schema(
  {
    setupName: {
      type: String,
      required: true,
      unique: true,
      default: "first-admin",
    },

    isCompleted: {
      type: Boolean,
      default: false,
    },
    setupKeyDisabled: {
  type: Boolean,
  default: false,
},

    completedAt: {
      type: Date,
      default: null,
    },

    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    pendingRegistrationId: {
  type: mongoose.Schema.Types.ObjectId,
  ref: "PendingAdminRegistration",
  default: null,
},

setupStartedAt: {
  type: Date,
  default: null,
},
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("AdminSetup", adminSetupSchema);

