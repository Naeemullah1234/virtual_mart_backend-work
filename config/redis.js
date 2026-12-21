
const { createClient } = require("redis");


  
if (
  !process.env.REDIS_HOST ||
  !process.env.REDIS_PORT ||
  !process.env.REDIS_PASSWORD
) {
  throw new Error("Redis environment variables are missing.");
}

const redisClient = createClient({
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,

  socket: {
    host: process.env.REDIS_HOST,
    port: Number(process.env.REDIS_PORT),
    reconnectStrategy: (retries) => {
      return Math.min(retries * 1000, 10000);
    },
  },
});

redisClient.on("error", (error) => {
  console.error("Redis Client Error:", error.message);
});

redisClient.on("connect", () => {
  console.log("Redis connecting...");
});

redisClient.on("ready", () => {
  console.log("Redis connected successfully!");
});

redisClient.on("reconnecting", () => {
  console.log("Redis reconnecting...");
});

const connectRedis = async () => {
  if (!redisClient.isOpen) {
    await redisClient.connect();
  }

  return redisClient;
};

// delete this before Diployment
const resetAdminLoginAttempts = async () => {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("Only available in development.");
  }

  await connectRedis();

 const keys = [];

for await (const key of redisClient.scanIterator({
  MATCH: "admin-*",
  COUNT: 100,
})) {
  keys.push(key);
}

if (keys.length > 0) {
  await redisClient.del(keys);
}

  return keys.length;
};

module.exports = {
  redisClient,
  connectRedis,
  resetAdminLoginAttempts,
};
