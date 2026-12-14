const { authenticator } = require("otplib");
const QRCode = require("qrcode");

authenticator.options = {
  step: 30,
  window: 1,
};

const generateTOTPSetup = async (email) => {
  const secret = authenticator.generateSecret();

  const otpauthUrl = authenticator.keyuri(
    email,
    "Check Mart Admin",
    secret
  );

  const qrCode = await QRCode.toDataURL(otpauthUrl);

  return {
    secret,
    qrCode,
  };
};

const regenerateTOTPQRCode = async (email, secret) => {
  const otpauthUrl = authenticator.keyuri(
    email,
    "Check Mart Admin",
    secret
  );

  return await QRCode.toDataURL(otpauthUrl);
};

const verifyTOTP = (secret, token) => {
  return authenticator.check(token, secret);
};

const verifyTOTPWithStep = (secret, token) => {
  const delta = authenticator.checkDelta(token, secret);

  if (delta === null) {
    return null;
  }

  const currentStep = Math.floor(Date.now() / 30000);

  return currentStep + delta;
};

module.exports = {
  generateTOTPSetup,
  verifyTOTP,
  verifyTOTPWithStep,
  regenerateTOTPQRCode,
};