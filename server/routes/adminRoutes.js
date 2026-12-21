const express = require("express");
const mongoose = require("mongoose");
const User = require("../models/User");
const Session = require("../models/Session");
const { disconnectSession } = require("../socket");
const { rateLimit } = require("../middleware/rateLimit");

const router = express.Router();
const fields = "name email phone organization responderId designation active approvalStatus approvedAt approvedBy reviewedAt reviewedBy reviewReason createdAt";
const transitions = {
  approve: { active: false, approvalStatus: "pending" },
  reject: { active: false, approvalStatus: "pending" },
  disable: { active: true, approvalStatus: { $nin: ["pending", "rejected", "disabled"] } },
};
const statuses = {
  pending: { active: false, approvalStatus: "pending" },
  approved: { active: true, approvalStatus: { $nin: ["pending", "rejected", "disabled"] } },
  inactive: { active: false, approvalStatus: { $ne: "pending" } },
};
const adminKey = req => String(req.auth.user._id);
const readLimit = rateLimit("admin-list", 120, 60000, adminKey);
const writeLimit = rateLimit("admin-action", 30, 60000, adminKey);

router.get("/responders", readLimit, async (req, res) => {
  const status = req.query.status ?? "pending";
  const page = Number(req.query.page ?? 1);
  if (typeof status !== "string" || !Object.hasOwn(statuses, status) ||
      !Number.isSafeInteger(page) || page < 1 || page > 10000) {
    return res.status(400).json({ success: false, message: "Invalid filter or page." });
  }
  const filter = { role: "responder", ...statuses[status] };
  const [responders, total, pending, approved, inactive] = await Promise.all([
    User.find(filter).select(fields).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 20).limit(20).lean(),
    User.countDocuments(filter),
    User.countDocuments({ role: "responder", ...statuses.pending }),
    User.countDocuments({ role: "responder", ...statuses.approved }),
    User.countDocuments({ role: "responder", ...statuses.inactive }),
  ]);
  res.json({ success: true, responders, total, page, pageSize: 20, counts: { pending, approved, inactive } });
});

router.patch("/responders/:id/:action", writeLimit, async (req, res) => {
  const { id, action } = req.params;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!mongoose.isValidObjectId(id) || !Object.hasOwn(transitions, action) ||
      reason.length > 240 || (action !== "approve" && !reason)) {
    return res.status(400).json({ success: false, message: "Invalid responder, action or reason (required for rejection or disabling, max 240 characters)." });
  }
  const now = new Date();
  const update = {
    active: action === "approve",
    approvalStatus: { approve: "approved", reject: "rejected", disable: "disabled" }[action],
    reviewedBy: req.auth.user._id, reviewedAt: now, reviewReason: reason,
  };
  if (action === "approve") Object.assign(update, { approvedAt: now, approvedBy: req.auth.user._id });
  // Conditional update prevents approving disabled accounts, changing citizens/admins, or double-review races.
  const responder = await User.findOneAndUpdate({ _id: id, role: "responder", ...transitions[action] },
    update, { returnDocument: "after", runValidators: true }).select(fields);
  if (!responder) return res.status(409).json({ success: false, message: "Responder not found or no longer eligible for this action. Refresh the list." });
  if (!update.active) {
    const sessions = await Session.find({ userId: responder._id }).select("_id").lean();
    await Session.deleteMany({ userId: responder._id });
    for (const session of sessions) disconnectSession(session._id);
  }
  res.json({ success: true, responder });
});
module.exports = router;
