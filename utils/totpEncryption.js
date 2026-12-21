const crypto = require("crypto");

const getEncryptionKey = () => {
  const keyHex = process.env.TOTP_ENCRYPTION_KEY || "";

if (!/^[a-f0-9]{64}$/i.test(keyHex)) {
  throw new Error("TOTP encryption key must be exactly 64 hexadecimal characters.");
}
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

  // ADD THIS VALIDATION
  if (typeof secret !== "string" || !secret.trim()) {
    throw new Error("Invalid TOTP secret.");
  }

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

  // ADD THIS VALIDATION
  if (typeof encryptedData !== "string") {
    throw new Error("Invalid encrypted TOTP data.");
  }

  const parts = encryptedData.split(":");

  if (parts.length !== 3) {
    throw new Error("Invalid encrypted TOTP data.");
  }

  const [iv, authTag, encrypted] = parts;
  if (
  !iv ||
  !authTag ||
  !encrypted ||
  !/^[a-f0-9]{24}$/i.test(iv) ||
  !/^[a-f0-9]{32}$/i.test(authTag) ||
  !/^(?:[a-f0-9]{2})+$/i.test(encrypted)
) {
  throw new Error("Invalid encrypted TOTP data.");
}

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