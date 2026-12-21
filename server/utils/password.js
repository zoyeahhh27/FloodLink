const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const scryptAsync = promisify(scrypt);
let inFlight = 0;
async function derive(...args) {
  if (inFlight >= 4) {
    const error = new Error("Authentication busy");
    error.status = 503;
    throw error;
  }
  inFlight++;
  try { return await scryptAsync(...args); }
  finally { inFlight--; }
}
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function validPassword(password) {
  return typeof password === "string" && password.length >= 15 &&
    Buffer.byteLength(password, "utf8") <= 256;
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64, options);
  return salt + ":" + key.toString("hex");
}

async function verifyPassword(password, saved) {
  const [salt, expected] = saved.split(":");
  const key = await derive(password, salt, 64, options);
  return timingSafeEqual(key, Buffer.from(expected, "hex"));
}

module.exports = { validPassword, hashPassword, verifyPassword };
