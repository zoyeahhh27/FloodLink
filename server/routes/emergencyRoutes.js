const express = require("express");
const EmergencyRequest = require("../models/EmergencyRequest");
const { notifyResponders } = require("../socket");
const { calculatePriority } = require("../utils/priorityEngine");
const { requireRole } = require("../middleware/auth");
const { rateLimit } = require("../middleware/rateLimit");
const { emergencyInput } = require("../utils/emergencyInput");
const mongoose = require("mongoose");
const { createHash } = require("node:crypto");
const hash = value => createHash("sha256").update(value).digest("hex");
const router = express.Router();

function enrich(emergency) {
  const { citizenId, updatedBy, submissionKey, submissionDigest, ...data } = emergency.toObject();
  const result = calculatePriority(data);
  return { ...data, priorityScore: result.score, priorityReasons: result.reasons };
}
function citizenView(emergency) {
  return { _id: emergency._id, status: emergency.status, emergencyType: emergency.emergencyType,
    createdAt: emergency.createdAt, updatedAt: emergency.updatedAt };
}

// SOS is intentionally public; authenticated citizens can associate reports with their account.
router.post("/", rateLimit("sos-ip", 30, 10 * 60 * 1000),
  rateLimit("sos-account-or-ip", 20, 10 * 60 * 1000, req => req.auth?.user.role === "citizen" ? String(req.auth.user._id) : req.ip),
  async (req, res) => {
    if (req.auth && req.auth.user.role !== "citizen") {
      return res.status(403).json({ success: false, message: "Use the citizen portal for SOS reports." });
    }
    const input = emergencyInput(req.body);
    if (!input) return res.status(400).json({ success: false, message: "Check coordinates, people counts, water level and description (max 2000 characters)." });
    const citizenId = req.auth?.user._id || null;
    const submissionId = req.body.submissionId;
    if (submissionId !== undefined && (typeof submissionId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId))) {
      return res.status(400).json({ success: false, message: "Invalid submission reference." });
    }
    const submissionKey = submissionId ? hash(JSON.stringify([String(citizenId), submissionId])) : null;
    const submissionDigest = hash(JSON.stringify(input));
    const result = calculatePriority(input);
    let emergency;
    try {
      emergency = await EmergencyRequest.create({ ...input, priority: result.priority, citizenId,
        ...(submissionKey ? { submissionKey, submissionDigest } : {}) });
    } catch (err) {
      if (!submissionKey || err.code !== 11000) throw err;
      const existing = await EmergencyRequest.findOne({ submissionKey });
      if (!existing || existing.submissionDigest !== submissionDigest) {
        return res.status(409).json({ success: false, message: "Submission reference already used for different details." });
      }
      return res.status(200).json({ success: true, message: "Emergency request already received.", emergency: citizenView(existing) });
    }
    res.status(201).json({ success: true, message: "Emergency request received.", emergency: citizenView(emergency) });
    void notifyResponders("newEmergency", enrich(emergency));
  }
);

router.get("/mine", requireRole("citizen"), async (req, res) => {
  const emergencies = await EmergencyRequest.find({ citizenId: req.auth.user._id }).sort({ createdAt: -1 }).limit(100);
  res.json({ success: true, emergencies: emergencies.map(citizenView) });
});

router.get("/", requireRole("responder"), async (_req, res) => {
  const emergencies = await EmergencyRequest.find().sort({ createdAt: -1 });
  res.json({ success: true, count: emergencies.length, emergencies: emergencies.map(enrich) });
});

router.patch("/:id/status", requireRole("responder"), async (req, res) => {
  const { status } = req.body || {};
  if (!mongoose.isValidObjectId(req.params.id) || !["new", "assigned", "rescued", "resolved"].includes(status)) {
    return res.status(400).json({ success: false, message: "Invalid emergency or status." });
  }
  const update = { status, updatedBy: req.auth.user._id };
  if (status === "assigned") {
    update.assignedResponder = req.auth.user.name;
    update.assignedAt = new Date();
  } else if (status === "new") {
    update.assignedResponder = null;
    update.assignedAt = null;
  }
  const emergency = await EmergencyRequest.findByIdAndUpdate(req.params.id, update, { returnDocument: "after", runValidators: true });
  if (!emergency) return res.status(404).json({ success: false, message: "Emergency request not found." });
  const payload = enrich(emergency);
  res.json({ success: true, message: "Emergency status updated successfully", emergency: payload });
  void notifyResponders("emergencyStatusUpdated", payload);
});
module.exports = router;
