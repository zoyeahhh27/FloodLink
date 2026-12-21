const { createHash, randomBytes } = require("node:crypto");
const User = require("../models/User");
const Session = require("../models/Session");

const digest = (token) => createHash("sha256").update(token).digest("hex");
const publicUser = (user) => ({ id: String(user._id), name: user.name, email: user.email, role: user.role });

async function createSession(user) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000);
  await Session.create({ _id: digest(token), userId: user._id, expiresAt });
  return { token, expiresAt, user: publicUser(user) };
}

async function lookupSession(sessionId) {
  const session = await Session.findOne({ _id: sessionId, expiresAt: { $gt: new Date() } });
  if (!session) return null;
  const user = await User.findOne({ _id: session.userId, active: true, role: { $in: ["citizen", "responder"] }, approvalStatus: { $nin: ["pending", "rejected", "disabled"] } });
  return user ? { user, session } : null;
}

async function authenticateToken(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return lookupSession(digest(token));
}

async function optionalAuth(req, res, next) {
  const header = req.get("Authorization");
  if (!header) return next();
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header);
  const auth = match && await authenticateToken(match[1]);
  if (!auth) return res.status(401).json({ success: false, message: "Session invalid or expired. Sign in again." });
  req.auth = auth;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth) return res.status(401).json({ success: false, message: "Sign in required." });
    if (roles.length && !roles.includes(req.auth.user.role)) {
      return res.status(403).json({ success: false, message: "Access denied." });
    }
    next();
  };
}

module.exports = { createSession, lookupSession, authenticateToken, optionalAuth, requireRole, publicUser };
