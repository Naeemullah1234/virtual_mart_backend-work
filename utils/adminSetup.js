const isDevelopment = process.env.NODE_ENV === "development";

const verifyAdminSetupKey = (providedKey) => {
  const setupKey = process.env.ADMIN_SETUP_KEY;

  if (!setupKey || !providedKey) {
    return false;
  }

  return providedKey === setupKey;
};

module.exports = {
  isDevelopment,
  verifyAdminSetupKey,
};