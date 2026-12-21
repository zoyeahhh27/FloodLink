const mongoose = require("mongoose");

module.exports = mongoose.model("User", new mongoose.Schema({
  name: { type: String, required: true, maxlength: 100 },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["citizen", "responder"], required: true },
  phone: { type: String, maxlength: 24 },
  organization: { type: String, maxlength: 120 },
  responderId: { type: String, maxlength: 80 },
  designation: { type: String, maxlength: 100 },
  approvalStatus: { type: String, enum: ["pending", "approved", "disabled"] },
  approvedAt: Date,
  active: { type: Boolean, default: true },
}, { timestamps: true }));
