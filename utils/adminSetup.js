
const crypto = require("crypto");

const isDevelopment = process.env.NODE_ENV === "development";

const verifyAdminSetupKey = (providedKey) => {
  const setupKey = process.env.ADMIN_SETUP_KEY;

  if (
    typeof setupKey !== "string" ||
typeof providedKey !== "string" ||
Buffer.byteLength(setupKey, "utf8") < 32 ||
providedKey.trim().length === 0
  ) {
    return false;
  }

  const providedBuffer = Buffer.from(providedKey, "utf8");
  const setupBuffer = Buffer.from(setupKey, "utf8");

  if (providedBuffer.length !== setupBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuffer, setupBuffer);
};

module.exports = {
  isDevelopment,
  verifyAdminSetupKey,
};
