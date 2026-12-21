const express = require("express");
const User = require("../models/User");
const Session = require("../models/Session");
const { validPassword, hashPassword, verifyPassword } = require("../utils/password");
const { createSession, optionalAuth, requireRole, publicUser } = require("../middleware/auth");
const { rateLimit } = require("../middleware/rateLimit");
const { disconnectSession } = require("../socket");
const router = express.Router();
const emailOf = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const field = (value, max) => typeof value === "string" && value.trim() && value.trim().length <= max ? value.trim() : null;
const dummyHash = "0".repeat(32) + ":" + "0".repeat(128);

function register(role) {
  return async (req, res) => {
    const body = req.body || {};
    const name = field(body.name, 100);
    const email = emailOf(body.email);
    const phone = field(body.phone, 24);
    const password = body.password;
    if (body.role !== undefined && body.role !== role) {
      return res.status(403).json({ success: false, message: "Use the registration form for your own portal." });
    }
    if (!name || !validEmail(email) || !phone || !/^\+?[\d ()-]+$/.test(phone) ||
        phone.replace(/\D/g, "").length < 7 || phone.replace(/\D/g, "").length > 15 ||
        !validPassword(password) || password !== body.confirmPassword) {
      return res.status(400).json({ success: false, message: "Enter your name, email, valid phone number and matching passwords (at least 15 characters, max 256 UTF-8 bytes)." });
    }
    let details = {};
    if (role === "responder") {
      const organization = field(body.organization, 120);
      const responderId = field(body.responderId, 80);
      const designation = field(body.designation, 100);
      if (!organization || !responderId || !designation) {
        return res.status(400).json({ success: false, message: "Enter your organization, responder ID and designation." });
      }
      details = { organization, responderId, designation, approvalStatus: "pending" };
    }
    try {
      const user = await User.create({ name, email, phone, passwordHash: await hashPassword(password),
        role, active: role === "citizen", ...details });
      if (role === "responder") {
        return res.status(201).json({ success: true, status: "pending", message: "Application received. An authorized operator must verify and approve your account before you can sign in." });
      }
      res.status(201).json(await createSession(user));
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ success: false, message: "Unable to register this email. Try signing in." });
      throw err;
    }
  };
}

function login(role) {
  return async (req, res) => {
    const { password } = req.body || {};
    const email = emailOf(req.body?.email);
    if (!validEmail(email) || typeof password !== "string" || Buffer.byteLength(password) > 256) {
      return res.status(400).json({ success: false, message: "Enter valid login information." });
    }
    const user = await User.findOne({ email }).select("+passwordHash");
    const verified = await verifyPassword(password, user?.passwordHash || dummyHash);
    if (!verified || user?.role !== role) {
      return res.status(401).json({ success: false, message: "Invalid credentials or account access." });
    }
    if (user.role === "responder" && user.approvalStatus === "pending") {
      return res.status(403).json({ success: false, message: "Your responder application is awaiting approval." });
    }
    if (!user.active || ["pending", "rejected", "disabled"].includes(user.approvalStatus)) {
      return res.status(401).json({ success: false, message: "Invalid credentials or account access." });
    }
    res.json(await createSession(user));
  };
}

const registrationLimit = rateLimit("register", 10, 60 * 60 * 1000);
const loginIPLimit = rateLimit("login-ip", 30, 15 * 60 * 1000);
const loginAccountLimit = rateLimit("login-account", 10, 15 * 60 * 1000, req => emailOf(req.body?.email).slice(0, 254));
for (const role of ["citizen", "responder"]) {
  router.post("/" + role + "/register", registrationLimit, register(role));
  router.post("/" + role + "/login", loginIPLimit, loginAccountLimit, login(role));
}

router.post("/admin/login", loginIPLimit, loginAccountLimit, login("admin"));

router.get("/me", optionalAuth, requireRole(), (req, res) => {
  res.json({ user: publicUser(req.auth.user), expiresAt: req.auth.session.expiresAt });
});
router.post("/logout", optionalAuth, requireRole(), async (req, res) => {
  await Session.deleteOne({ _id: req.auth.session._id });
  disconnectSession(req.auth.session._id);
  res.status(204).end();
});
module.exports = router;
