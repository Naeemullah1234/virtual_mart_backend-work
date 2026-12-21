
require("dotenv").config();

const { Queue } = require("bullmq");
const IORedis = require("ioredis");


const requiredEnv = [
  "REDIS_HOST",
  "REDIS_PORT",
  "REDIS_PASSWORD",
];

for (const key of requiredEnv) {
  if (!process.env[key]?.trim()) {
    throw new Error(`${key} is missing in environment variables.`);
  }
}

const redisPort = Number(process.env.REDIS_PORT);

if (!Number.isInteger(redisPort) || redisPort < 1 || redisPort > 65535) {
  throw new Error("Invalid REDIS_PORT.");
}

const redisConnection = new IORedis({
  host: process.env.REDIS_HOST,
  port: redisPort,
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,

  maxRetriesPerRequest: null,

  retryStrategy: (times) => {
    return Math.min(times * 1000, 10000);
  },
});

redisConnection.on("connect", () => {
  console.log("BullMQ Redis connecting...");
});

redisConnection.on("ready", () => {
  console.log("BullMQ Redis connected successfully!");
});

redisConnection.on("error", (error) => {
  console.error("BullMQ Redis Error:", error.message);
});

const emailQueue = new Queue("emailQueue", {
  connection: redisConnection,

  defaultJobOptions: {
    // MongoDB will manage email retries.
    // BullMQ is only responsible for queue processing.
    removeOnComplete: true,
    removeOnFail: true,
  },
});

module.exports = emailQueue;
