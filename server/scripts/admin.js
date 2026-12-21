// Trusted operator only. No public administrator registration.
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");
const Session = require("../models/Session");
const { validPassword, hashPassword } = require("../utils/password");

async function main() {
  const [action, rawEmail, name] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if (!["create", "disable"].includes(action) || !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Usage: node scripts/admin.js create EMAIL NAME (password via stdin), or disable EMAIL");
  }
  let passwordHash;
  if (action === "create") {
    if (process.stdin.isTTY) throw new Error("Pipe a password using a hidden shell prompt.");
    const chunks = [];
    let length = 0;
    for await (const chunk of process.stdin) {
      length += chunk.length;
      if (length > 258) throw new Error("Password too long");
      chunks.push(chunk);
    }
    const password = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
    if (!name?.trim() || name.trim().length > 100 || !validPassword(password)) throw new Error("Name and valid password required.");
    passwordHash = await hashPassword(password);
  }
  await mongoose.connect(process.env.MONGO_URI);
  await User.init();
  if (action === "create") {
    await User.create({ email, name: name.trim(), passwordHash, role: "admin", active: true });
    console.log("Administrator account created.");
  } else {
    const admin = await User.findOneAndUpdate({ email, role: "admin" }, { active: false }, { returnDocument: "after" });
    if (!admin) throw new Error("Administrator account not found.");
    await Session.deleteMany({ userId: admin._id });
    console.log("Administrator disabled and sessions revoked.");
  }
}
main().catch(err => {
  console.error(err.code === 11000 ? "Account already exists; no role changes made." : err.message);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
