const mongoose = require("mongoose");

module.exports = mongoose.model("Session", new mongoose.Schema({
  // Only the SHA-256 digest of the random bearer token is stored.
  _id: String,
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}));
