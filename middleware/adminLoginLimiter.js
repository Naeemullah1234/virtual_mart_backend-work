const rateLimit = require("express-rate-limit");
const { RedisStore } = require("rate-limit-redis");
const { redisClient, connectRedis } = require("../config/redis");

const adminLoginLimiter = rateLimit({
  windowMs: 30 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,

  store: new RedisStore({
    sendCommand: async (...args) => {
  await connectRedis();
  return redisClient.sendCommand(args);
},
  }),


  handler: (req, res) => {
    return res.status(429).json({
      success: false,
     message: "Too many login attempts. Please try again after 30 minutes.",
    });
  },
});

module.exports = { adminLoginLimiter };