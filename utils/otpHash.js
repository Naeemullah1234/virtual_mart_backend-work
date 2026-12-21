const crypto = require("crypto");

const hashOTP = (otp) => {
if (typeof otp !== "string" || otp.length === 0) {
  throw new Error("Invalid value to hash.");
}
  if (
  typeof process.env.OTP_SECRET !== "string" ||
  process.env.OTP_SECRET.length < 32
) {
  throw new Error("OTP_SECRET must be at least 32 characters.");
}
  return crypto
    .createHmac("sha256", process.env.OTP_SECRET)
    .update(otp)
    .digest("hex");
};

module.exports = { hashOTP };