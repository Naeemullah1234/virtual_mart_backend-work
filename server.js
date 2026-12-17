const dotenv = require("dotenv");
dotenv.config();

const express = require("express");
const path = require("path");
const cors = require("cors");
const cron = require("node-cron");
const {startEmailDispatcher,} = require("./services/emailDispatcher.service");
const connectDB = require("./config/db");
const cleanupOrphanImages = require("./utils/cleanupOrphanImages");
const routes = require("./routes");
const adminRoutes = require("./routes/admin.routes");
const {startOrderNotificationRetry,} = require("./services/orderNotification.service");
const recoverFirstAdminSetup = require("./utils/recoverFirstAdminSetup");
const helmet = require("helmet");
const mongoose = require("mongoose");
const { connectRedis } = require("./config/redis");

const app = express();
// Security Middleware
app.use(helmet());

// CORS Configuration
const allowedOrigins = (
  process.env.CORS_ORIGINS || "http://localhost:3000,http://192.168.0.112:3000"
)
  .split(",")
  .map((origin) => origin.trim());

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
  })
);

// Middleware

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/uploads",express.static(path.join(__dirname, "uploads")));

// Routes
app.use("/api/admins", adminRoutes);
app.use("/api", routes);

// Global Error Handler
app.use((err, req, res, next) => {
  console.error("GLOBAL API ERROR:", err);

  if (res.headersSent) {
    return next(err);
  }

 const statusCode =
  err.name === "MulterError"
    ? 400
    : Number.isInteger(err.statusCode) &&
      err.statusCode >= 400 &&
      err.statusCode <= 599
    ? err.statusCode
    : 500;

const message =
  statusCode < 500 && typeof err.message === "string"
    ? err.message
    : "Internal server error.";

  return res.status(statusCode).json({
    success: false,
    message,
  });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API Not Found",
  });
});

const PORT = process.env.PORT || 5000;

// Application Startup
const startServer = async () => {
  try {
    // 1. Connect MongoDB first
    await connectDB();

    // 2. Connect Redis before accepting requests
   await connectRedis();

    await recoverFirstAdminSetup();

    console.log("CONNECTED DATABASE:", mongoose.connection.name);
   console.log("CONNECTED HOST:", mongoose.connection.host);

    // Start MongoDB to Redis email dispatcher
startEmailDispatcher();

    // 2. Start order notification retry after DB connection
    startOrderNotificationRetry();

    // 3. Schedule orphan image cleanup
    cron.schedule(
      "0 2 * * *",
      async () => {
        try {
          await cleanupOrphanImages();
        } catch (error) {
          console.error("ORPHAN IMAGE CLEANUP ERROR:", error);
        }
      },
      {
        timezone: "Asia/Karachi",
      }
    );

    // 4. Start HTTP server
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });

  } catch (error) {
    console.error("SERVER STARTUP FAILED:", error);

    process.exit(1);
  }
};

startServer();
