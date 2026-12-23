import crypto from "node:crypto";

const ALGO = "aes-256-gcm";

function getMasterKey() {
  const hex = process.env.GATEWAY_MASTER_KEY || "";
  if (hex.length !== 64) {
    throw new Error("GATEWAY_MASTER_KEY must be 64 hex chars (32 bytes)");
  }
  return Buffer.from(hex, "hex");
}

export function hashSecret(secret) {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

export function encryptSecret(plaintext) {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptSecret(payload) {
  const [ivHex, tagHex, encHex] = String(payload || "").split(":");
  if (!ivHex || !tagHex || !encHex) throw new Error("Invalid encrypted secret format");
  const key = getMasterKey();
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(encHex, "hex")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}
