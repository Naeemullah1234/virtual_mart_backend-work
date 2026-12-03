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

const verifyTOTP = (secret, token) => {
  return authenticator.check(token, secret);
};

module.exports = {
  generateTOTPSetup,
  verifyTOTP,
};