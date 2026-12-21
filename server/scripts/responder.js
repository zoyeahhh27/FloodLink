// Run only from a trusted operator shell against the intended database.
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");
const Session = require("../models/Session");
const { validPassword, hashPassword } = require("../utils/password");

async function main() {
  const [action, rawEmail, name] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if (!["create", "approve", "disable", "pending"].includes(action) || (action !== "pending" && ( !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) {
    throw new Error("Usage: node scripts/responder.js create EMAIL NAME (password via stdin), pending, approve EMAIL, or disable EMAIL");
  }
  let passwordHash;
  if (action === "create") {
    // Accept the password through stdin, not argv or a committed environment file.
    if (process.stdin.isTTY) throw new Error("Pipe a password into stdin using a hidden shell prompt (see AUTH_REVIEW.md).");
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
    await User.create({ email, name: name.trim(), passwordHash, role: "responder", approvalStatus: "approved", approvedAt: new Date() });
    console.log("Responder account created.");
  } else if (action === "pending") {
    const users = await User.find({ role: "responder", approvalStatus: "pending" })
      .select("name email phone organization responderId designation createdAt -_id").lean();
    console.log(JSON.stringify(users, null, 2));
  } else if (action === "approve") {
    const user = await User.findOneAndUpdate(
      { email, role: "responder", approvalStatus: "pending", active: false },
      { approvalStatus: "approved", active: true, approvedAt: new Date() },
      { returnDocument: "after" });
    if (!user) throw new Error("No pending responder application for this email.");
    console.log("Responder application approved.");
  } else {
    const user = await User.findOneAndUpdate({ email, role: "responder" }, { active: false, approvalStatus: "disabled" }, { returnDocument: "after" });
    if (!user) throw new Error("Responder account not found.");
    await Session.deleteMany({ userId: user._id });
    console.log("Responder disabled and sessions revoked.");
  }
}

main().catch(err => { console.error(err.code === 11000 ? "Account already exists; no role changes made." : err.message); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
