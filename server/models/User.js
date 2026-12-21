const mongoose = require("mongoose");

module.exports = mongoose.model("User", new mongoose.Schema({
  name: { type: String, required: true, maxlength: 100 },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["citizen", "responder", "admin"], required: true },
  phone: { type: String, maxlength: 24 },
  organization: { type: String, maxlength: 120 },
  responderId: { type: String, maxlength: 80 },
  designation: { type: String, maxlength: 100 },
  approvalStatus: { type: String, enum: ["pending", "approved", "rejected", "disabled"] },
  approvedAt: Date,
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewReason: { type: String, maxlength: 240 },
  active: { type: Boolean, default: true },
}, { timestamps: true }));
