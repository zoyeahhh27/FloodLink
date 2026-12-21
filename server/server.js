const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const http = require("node:http");
require("dotenv").config();
const { initSocket } = require("./socket");
const { optionalAuth, requireRole } = require("./middleware/auth");
const { rateLimit } = require("./middleware/rateLimit");
const User = require("./models/User");
const Session = require("./models/Session");
const RateBucket = require("./models/RateBucket");
const EmergencyRequest = require("./models/EmergencyRequest");

function createApp() {
  if (!process.env.RATE_LIMIT_SECRET || process.env.RATE_LIMIT_SECRET.length < 32) {
    throw new Error("Set RATE_LIMIT_SECRET to a random value of at least 32 characters.");
  }
  const app = express();
  app.disable("x-powered-by");
  const hops = Number(process.env.TRUST_PROXY_HOPS || 0);
  if (!Number.isInteger(hops) || hops < 0) throw new Error("Invalid TRUST_PROXY_HOPS");
  app.set("trust proxy", hops);
  const origins = (process.env.CLIENT_ORIGINS || "http://localhost:5173,http://127.0.0.1:5173")
    .split(",").map(s => s.trim()).filter(Boolean);
  app.use(cors({ origin: origins, methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"], exposedHeaders: ["Retry-After"] }));
  app.use(express.json({ limit: "16kb" }));
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    res.set("X-Content-Type-Options", "nosniff");
    next();
  });
  const server = http.createServer(app);
  initSocket(server, origins);
  app.use("/api/auth", require("./routes/authRoutes"));
  app.use("/api/admin", optionalAuth, requireRole("admin"), require("./routes/adminRoutes"));
  app.use("/api/emergencies", optionalAuth, require("./routes/emergencyRoutes"));
  const responder = [optionalAuth, requireRole("responder")];
  app.use("/api/shelters", ...responder, require("./routes/shelterRoutes"));
  app.use("/api/hazards", ...responder, require("./routes/hazardRoutes"));
  app.use("/api/evacuation", ...responder, rateLimit("routing", 60, 60000, req => String(req.auth.user._id)), require("./routes/evacuationRoutes"));
  app.get("/", (_req, res) => res.json({ message: "FloodLink API is running 🌊🚨" }));
  app.use("/api", (_req, res) => res.status(404).json({ success: false, message: "API endpoint not found." }));
  app.use((err, _req, res, _next) => {
    if (err.status === 400 || err.status === 413) return res.status(err.status).json({ success: false, message: "Invalid or oversized request." });
    if (err.status === 503) return res.status(503).json({ success: false, message: "Authentication is busy. Retry shortly." });
    console.error("Request failed:", err.name);
    res.status(500).json({ success: false, message: "Service unavailable. Please try again." });
  });
  return { app, server };
}

async function start() {
  const { server } = createApp();
  await mongoose.connect(process.env.MONGO_URI);
  await Promise.all([User.init(), Session.init(), RateBucket.init(), EmergencyRequest.init()]);
  const port = process.env.PORT || 5050;
  server.listen(port, () => console.log("FloodLink server running on port " + port));
}
if (require.main === module) start().catch(err => {
  console.error("Startup failed:", err.name);
  process.exit(1);
});
module.exports = { createApp };
