
const rateLimit = require("express-rate-limit");
const { RedisStore } = require("rate-limit-redis");
const { redisClient, connectRedis } = require("../config/redis");

const createAdminLimiter = ({ windowMs, limit, prefix, message }) => {
  return rateLimit({
    windowMs,
    limit,
    skip: () => process.env.NODE_ENV !== "production",
    standardHeaders: "draft-8",
    legacyHeaders: false,

    store: new RedisStore({
      prefix,
      sendCommand: async (...args) => {
        await connectRedis();
        return redisClient.sendCommand(args);
      },
    }),

    handler: (req, res) => {
      return res.status(429).json({
        success: false,
        message,
      });
    },
  });
};

// ONLY FOR PRODUCTION
const adminLoginLimiter = createAdminLimiter({
  windowMs: 30 * 60 * 1000,
  limit: 5,
  prefix: "admin-login:",
  message: "Too many login attempts. Please try again after 30 minutes.",
});

const adminPasswordResetLimiter = createAdminLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  prefix: "admin-password-reset:",
  message: "Too many password reset requests. Please try again after 15 minutes.",
});

const adminPasswordVerificationLimiter = createAdminLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  prefix: "admin-password-verification:",
  message: "Too many verification attempts. Please try again after 15 minutes.",
});


// ONLY FOR PRODUCTION
const adminBackupCodeLimiter = createAdminLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  prefix: "admin-backup-codes:",
  message: "Too many backup code requests. Please try again after 15 minutes.",
});

const adminTotpSetupLimiter = createAdminLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  prefix: "admin-totp-setup:",
  message: "Too many Authenticator setup attempts. Please try again after 15 minutes.",
});

const adminRefreshTokenLimiter = createAdminLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  prefix: "admin-refresh-token:",
  message: "Too many token refresh requests. Please try again after 15 minutes.",
});

const adminRegistrationLimiter = createAdminLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  prefix: "admin-registration:",
  message: "Too many registration attempts. Please try again after 15 minutes.",
});

module.exports = {
  adminLoginLimiter,
  adminPasswordResetLimiter,
  adminPasswordVerificationLimiter,
  adminBackupCodeLimiter,
  adminTotpSetupLimiter,
  adminRefreshTokenLimiter,
  adminRegistrationLimiter,
};
