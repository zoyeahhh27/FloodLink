const { createHmac } = require("node:crypto");
const RateBucket = require("../models/RateBucket");

function rateLimit(scope, limit, windowMs, key = (req) => req.ip) {
  return async (req, res, next) => {
    const now = Date.now();
    const end = Math.floor(now / windowMs) * windowMs + windowMs;
    const id = createHmac("sha256", process.env.RATE_LIMIT_SECRET)
      .update(JSON.stringify([scope, key(req), end])).digest("hex");
    const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(end) } };
    let bucket;
    try {
      bucket = await RateBucket.findOneAndUpdate({ _id: id }, update, { upsert: true, returnDocument: "after" });
    } catch (err) {
      if (err.code !== 11000) throw err;
      bucket = await RateBucket.findOneAndUpdate({ _id: id }, update, { returnDocument: "after" });
    }
    if (bucket.count > limit) {
      res.set("Retry-After", String(Math.ceil((end - now) / 1000)));
      return res.status(429).json({ success: false, message: "Too many requests. Please try again shortly. For urgent help, contact local emergency services directly." });
    }
    next();
  };
}

module.exports = { rateLimit };
