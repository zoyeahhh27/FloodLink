const express = require("express");
const User = require("../models/User");
const Session = require("../models/Session");
const { validPassword, hashPassword, verifyPassword } = require("../utils/password");
const { createSession, optionalAuth, requireRole, publicUser } = require("../middleware/auth");
const { rateLimit } = require("../middleware/rateLimit");
const { disconnectSession } = require("../socket");
const router = express.Router();
const emailOf = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";
const validEmail = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
// Precomputed dummy shape: missing accounts still incur the same password derivation.
const dummyHash = "0".repeat(32) + ":" + "0".repeat(128);

router.post("/register", rateLimit("register", 10, 60 * 60 * 1000), async (req, res) => {
  const { name, password } = req.body || {};
  const email = emailOf(req.body?.email);
  if (typeof name !== "string" || !name.trim() || name.trim().length > 100 ||
      !validEmail(email) || !validPassword(password)) {
    return res.status(400).json({ success: false, message: "Enter a name, valid email and password of at least 15 characters (max 256 UTF-8 bytes)." });
  }
  if (req.body.role !== undefined && req.body.role !== "citizen") {
    return res.status(403).json({ success: false, message: "Responder accounts are provisioned by an administrator." });
  }
  try {
    const user = await User.create({ name: name.trim(), email, passwordHash: await hashPassword(password), role: "citizen" });
    res.status(201).json(await createSession(user));
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ success: false, message: "Unable to register this email. Try signing in." });
    throw err;
  }
});

router.post("/login", rateLimit("login-ip", 30, 15 * 60 * 1000),
  rateLimit("login-account", 10, 15 * 60 * 1000, req => emailOf(req.body?.email).slice(0, 254)),
  async (req, res) => {
    const { password, role } = req.body || {};
    const email = emailOf(req.body?.email);
    if (!validEmail(email) || typeof password !== "string" || Buffer.byteLength(password) > 256 ||
        !["citizen", "responder"].includes(role)) {
      return res.status(400).json({ success: false, message: "Enter valid login information." });
    }
    const user = await User.findOne({ email }).select("+passwordHash");
    const verified = await verifyPassword(password, user?.passwordHash || dummyHash);
    if (!verified || !user?.active || user.role !== role) {
      return res.status(401).json({ success: false, message: "Invalid credentials or account access." });
    }
    res.json(await createSession(user));
  }
);

router.get("/me", optionalAuth, requireRole(), (req, res) => {
  res.json({ user: publicUser(req.auth.user), expiresAt: req.auth.session.expiresAt });
});
router.post("/logout", optionalAuth, requireRole(), async (req, res) => {
  await Session.deleteOne({ _id: req.auth.session._id });
  disconnectSession(req.auth.session._id);
  res.status(204).end();
});
module.exports = router;
