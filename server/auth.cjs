const { promisify } = require("node:util");
const { randomBytes, scrypt: scryptCallback, timingSafeEqual, createHash } = require("node:crypto");

const scrypt = promisify(scryptCallback);
const SCRYPT_OPTIONS = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const DERIVED_KEY_BYTES = 64;

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derivedKey = await scrypt(password, salt, DERIVED_KEY_BYTES, SCRYPT_OPTIONS);
  return `scrypt$${SCRYPT_OPTIONS.N}$${SCRYPT_OPTIONS.r}$${SCRYPT_OPTIONS.p}$${salt.toString("base64url")}$${derivedKey.toString("base64url")}`;
}

async function verifyPassword(password, encoded) {
  const [algorithm, nValue, rValue, pValue, saltValue, keyValue, extra] = encoded.split("$");
  const n = Number(nValue);
  const r = Number(rValue);
  const p = Number(pValue);
  if (
    extra !== undefined ||
    algorithm !== "scrypt" ||
    n !== SCRYPT_OPTIONS.N ||
    r !== SCRYPT_OPTIONS.r ||
    p !== SCRYPT_OPTIONS.p ||
    !/^[A-Za-z0-9_-]{22}$/.test(saltValue ?? "") ||
    !/^[A-Za-z0-9_-]{86}$/.test(keyValue ?? "")
  ) {
    return false;
  }

  const salt = Buffer.from(saltValue, "base64url");
  const expected = Buffer.from(keyValue, "base64url");
  const actual = await scrypt(password, salt, DERIVED_KEY_BYTES, SCRYPT_OPTIONS);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function createSessionToken() {
  return randomBytes(32).toString("base64url");
}

function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

module.exports = { createSessionToken, hashPassword, hashSessionToken, verifyPassword };
