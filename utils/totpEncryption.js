const crypto = require("crypto");

const getEncryptionKey = () => {
  const key = Buffer.from(
    process.env.TOTP_ENCRYPTION_KEY || "",
    "hex"
  );

  if (key.length !== 32) {
    throw new Error("Invalid TOTP encryption key.");
  }

  return key;
};

const encryptTOTPSecret = (secret) => {
  const iv = crypto.randomBytes(12);

  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    iv
  );

  let encrypted = cipher.update(secret, "utf8", "hex");
  encrypted += cipher.final("hex");

  const authTag = cipher.getAuthTag().toString("hex");

  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
};

const decryptTOTPSecret = (encryptedData) => {
  const [iv, authTag, encrypted] = encryptedData.split(":");

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(iv, "hex")
  );

  decipher.setAuthTag(Buffer.from(authTag, "hex"));

  let decrypted = decipher.update(encrypted, "hex", "utf8");
  decrypted += decipher.final("utf8");

  return decrypted;
};

module.exports = {
  encryptTOTPSecret,
  decryptTOTPSecret,
};