require("dotenv").config();

const { Worker } = require("bullmq");
const IORedis = require("ioredis");
const crypto = require("crypto");
const connectDB = require("../config/db");
const EmailJob = require("../models/emailJob.model");
const PendingCustomerRegistration = require("../models/pendingCustomerRegistration.model");
const PendingAdminRegistration = require("../models/pendingAdminRegistration.model");
const Customer = require("../models/customer.model");
const {sendOTPEmail,sendAdminLoginLockoutAlert,sendOrderStatusEmail,sendInvoiceEmail,} = require("../utils/sendEmail");
const { decryptPayload } = require("../utils/emailPayloadEncryption");
const { hashOTP } = require("../utils/otpHash");
const Admin = require("../models/admin.model");
const AdminSetup = require("../models/adminSetup.model");
const PendingAdminDeletion = require("../models/pendingAdminDeletion.model");


const LOCK_MINUTES = 10;
const FAILED_RETENTION_DAYS = 7;
const redisConnection = new IORedis({
  host: process.env.REDIS_HOST,
  port: Number(process.env.REDIS_PORT),
  username: process.env.REDIS_USERNAME,
  password: process.env.REDIS_PASSWORD,
  maxRetriesPerRequest: null,

  retryStrategy: (times) => Math.min(times * 1000, 10000),
});

redisConnection.on("error", (error) => {
  console.error("EMAIL WORKER REDIS ERROR:", error.message);
});

const getDeleteDate = () =>
  new Date(
    Date.now() +
      FAILED_RETENTION_DAYS * 24 * 60 * 60 * 1000
  );

const processOTPEmail = async (job) => {
  const { jobId } = job.data;

  const jobType = job.name;

  if (!jobId) {
    throw new Error("Email job ID is missing.");
  }

  const now = new Date();
  const lockToken = crypto.randomUUID();

  // 1. Atomically claim MongoDB job
  const emailJob = await EmailJob.findOneAndUpdate(
    {
      jobId,
     type: jobType,
      status: "queued",
     $expr: {
  $lt: ["$attempts", "$maxAttempts"],
},
      $or: [
        { jobExpiresAt: null },
        { jobExpiresAt: { $gt: now } },
      ],
    },
    {
      $set: {
        status: "processing",
        lockToken,
        lockedAt: now,
        lockedUntil: new Date(
          now.getTime() + LOCK_MINUTES * 60 * 1000
        ),
      },
      $inc: {
        attempts: 1,
      },
    },
    {
      new: true,
    }
  ).select("+payloadEncrypted");

  // Another worker may already have claimed or completed it
  if (!emailJob) {
    console.log(`Email job not claimable: ${jobId}`);
    return;
  }


  let lockLost = false;

const assertEmailJobLock = async () => {
  if (lockLost) {
    throw new Error("Email job lock lost. Sending cancelled.");
  }

  const ownsLock = await EmailJob.exists({
    _id: emailJob._id,
    status: "processing",
    lockToken,
    lockedUntil: { $gt: new Date() },
  });

  if (!ownsLock) {
    lockLost = true;
    throw new Error("Email job lock lost. Sending cancelled.");
  }
};

    // Renew MongoDB lock every 2 minutes
const lockRenewal = setInterval(async () => {
  try {
    const renewed = await EmailJob.updateOne(
      {
        _id: emailJob._id,
        status: "processing",
        lockToken,
          lockedUntil: { $gt: new Date() },
      },
      {
        $set: {
          lockedUntil: new Date(
            Date.now() + LOCK_MINUTES * 60 * 1000
          ),
        },
      }
    );

    if (renewed.modifiedCount !== 1) {
      lockLost = true;
      console.error(
        `MongoDB lock renewal failed: ${jobId}`
      );
    }
  } catch (error) {
  lockLost = true;

  console.error(
    `MongoDB lock renewal error (${jobId}):`,
    error.message
  );
}
}, 2 * 60 * 1000);

lockRenewal.unref();

  try {

    const payload = decryptPayload(emailJob.payloadEncrypted);

    if (
  !payload ||
  typeof payload !== "object" ||
  Array.isArray(payload)
) {
  throw new Error("Invalid email job payload.");
}


if (jobType === "adminLoginLockoutAlert") {
  const { email, lockUntil } = payload;
  const parsedLockUntil = new Date(lockUntil);


  if (
  !email ||
  typeof email !== "string" ||
  email.trim().toLowerCase() !== emailJob.recipient ||
  !lockUntil ||
  Number.isNaN(parsedLockUntil.getTime())
) {
  throw new Error("Invalid admin lockout alert payload.");
}

    if (parsedLockUntil.getTime() <= Date.now()) {
    const error = new Error("Admin lockout alert has expired.");
    error.code = "EMAIL_JOB_EXPIRED";
    throw error;
  }

  const activeLockout = await Admin.exists({
  email: emailJob.recipient,
  isVerified: true,
  isBlocked: false,
  loginLockedUntil: parsedLockUntil,
});

if (!activeLockout) {
  const error = new Error(
    "Admin lockout is no longer active."
  );

  error.code = "EMAIL_JOB_EXPIRED";
  throw error;
}

await assertEmailJobLock();

await sendAdminLoginLockoutAlert(email, parsedLockUntil);

} else if (
  ["sendOrderStatus", "sendInvoice"].includes(jobType)
) {
  const { order, status, invoiceUrl } = payload;

  if (
    !order ||
    typeof order !== "object" ||
    Array.isArray(order) ||
    typeof order.orderNumber !== "string" ||
    typeof order.shippingAddress?.fullName !== "string" ||
    !Number.isFinite(Number(order.grandTotal))
  ) {
    throw new Error("Invalid order email payload.");
  }

  await assertEmailJobLock();

  if (jobType === "sendOrderStatus") {
    const allowedStatuses = [
      "confirmed",
      "processing",
      "shipped",
      "delivered",
      "cancelled",
      "pending",
    ];

    if (!allowedStatuses.includes(status)) {
      throw new Error("Invalid order status email payload.");
    }

    await sendOrderStatusEmail(
      emailJob.recipient,
      order,
      status
    );

  } else {
    if (typeof invoiceUrl !== "string") {
      throw new Error("Invalid invoice URL.");
    }

    let parsedInvoiceUrl;

    try {
      parsedInvoiceUrl = new URL(invoiceUrl);
    } catch {
      throw new Error("Invalid invoice URL.");
    }

    if (parsedInvoiceUrl.protocol !== "https:") {
      throw new Error("Invoice URL must use HTTPS.");
    }

    await sendInvoiceEmail(
      emailJob.recipient,
      order,
      invoiceUrl
    );
  }

} else {

  
let otpRecord;

const { email, otp } = payload;

if (
  typeof email !== "string" ||
  !email.trim() ||
  typeof otp !== "string" ||
  !/^\d{6}$/.test(otp) ||
  !otp.trim()
) {
  throw new Error("Invalid OTP email payload.");
}

if (jobType === "sendOTP") {
  otpRecord = await PendingCustomerRegistration.findOne({
    email: emailJob.recipient,
    expiresAt: { $gt: new Date() },
    otpExpiresAt: { $gt: new Date() },
  });

} else if (jobType === "sendAdminOTP") {
 otpRecord = await PendingAdminRegistration.findOne({
  email: emailJob.recipient,
  registrationType: { $in: ["firstAdmin", "adminCreated"] },
  emailOtpVerifiedAt: null,
  otpAttempts: { $lt: 3 },
  expiresAt: { $gt: new Date() },
  otpExpiresAt: { $gt: new Date() },
});

if (
  otpRecord &&
  otpRecord.registrationType === "adminCreated"
) {
  const firstAdminSetup = await AdminSetup.findOne({
    setupName: "first-admin",
    isCompleted: true,
    setupKeyDisabled: true,
  }).select("adminId");

  const approvingAdmin = firstAdminSetup?.adminId
    ? await Admin.findOne({
        _id: firstAdminSetup.adminId,
        role: "admin",
        isVerified: true,
        isBlocked: false,
        isTotpEnabled: true,
      }).select("_id")
    : null;

  if (
  !approvingAdmin ||
  !otpRecord.createdBy ||
  otpRecord.createdBy.toString() !== approvingAdmin._id.toString()
) {
    const error = new Error(
      "Admin registration is no longer authorized."
    );
    error.code = "EMAIL_JOB_EXPIRED";
    throw error;
  }
}
  


} else if (jobType === "sendAdminApprovalOTP") {

  const firstAdminSetup = await AdminSetup.findOne({
  setupName: "first-admin",
  isCompleted: true,
  setupKeyDisabled: true,
}).select("adminId");

const approvingAdmin = firstAdminSetup?.adminId
  ? await Admin.findOne({
      _id: firstAdminSetup.adminId,
      email: emailJob.recipient,
      role: "admin",
      isVerified: true,
      isBlocked: false,
      isTotpEnabled: true,
    }).select("_id")
  : null;

if (!approvingAdmin) {
  const error = new Error(
    "Authorized Super Admin not found. Approval email cancelled."
  );
  error.code = "EMAIL_JOB_EXPIRED";
  throw error;
}
  const normalizedEmail = email.trim().toLowerCase();

otpRecord = await PendingAdminRegistration.findOne({
  email: normalizedEmail,
  registrationType: "adminCreated",
  createdBy: firstAdminSetup.adminId,
  approvalVerifiedAt: null,
  approvalTotpVerifiedAt: null,
  approvalOtpAttempts: { $lt: 3 },
  expiresAt: { $gt: new Date() },
  approvalOtpExpiresAt: { $gt: new Date() },
});

if (!otpRecord) {
  const targetAdmin = await Admin.findOne({
    email: normalizedEmail,
    role: "admin",
  }).select("_id");

  if (targetAdmin) {
    otpRecord = await PendingAdminDeletion.findOne({
      targetAdmin: targetAdmin._id,
      status: "pending",
      approvalOtpAttempts: { $lt: 3 },
      expiresAt: { $gt: new Date() },
      approvalOtpExpiresAt: { $gt: new Date() },
    });
  }
}

  } else if (jobType === "sendForgotPasswordOTP") {
  otpRecord = await Customer.findOne({
    email: emailJob.recipient,
    isDeleted: false,
    otpPurpose: "forgotPassword",
    otpExpiresAt: { $gt: new Date() },
  });

} else if (jobType === "sendAdminForgotPasswordOTP") {
  otpRecord = await Admin.findOne({
    email: emailJob.recipient,
    isVerified: true,
    isBlocked: false,
    otpPurpose: "forgotPassword",
    otpExpiresAt: { $gt: new Date() },
    otpAttempts: { $lt: 3 },
  }).select("+otp");
}
if (!otpRecord) {
  const error = new Error(
    "Registration or OTP has expired or been replaced."
  );

  error.code = "OTP_EXPIRED_OR_REPLACED";
  throw error;
}

    if (
  !email ||
  !otp ||
  (
    jobType !== "sendAdminApprovalOTP" &&
    email.trim().toLowerCase() !== emailJob.recipient
  )
) {
      throw new Error("Invalid OTP email payload.");
    }

    // 4. Verify this is still the latest OTP
   const savedOTPHash =
  jobType === "sendAdminApprovalOTP"
    ? otpRecord.approvalOtpHash
    : ["sendForgotPasswordOTP", "sendAdminForgotPasswordOTP"].includes(jobType)
    ? otpRecord.otp
    : otpRecord.otpHash;
   

if (
  typeof savedOTPHash !== "string" ||
  !/^[a-f0-9]{64}$/i.test(savedOTPHash)
) {
  const error = new Error("Invalid or missing saved OTP hash.");
  error.code = "OTP_EXPIRED_OR_REPLACED";
  throw error;
}

const incomingOTPHash = hashOTP(otp);

if (
  !crypto.timingSafeEqual(
    Buffer.from(incomingOTPHash, "hex"),
    Buffer.from(savedOTPHash, "hex")
  )
) {
  const error = new Error("OTP has been replaced by a newer OTP.");
  error.code = "OTP_EXPIRED_OR_REPLACED";
  throw error;
}

await assertEmailJobLock();
    // 5. Send email
await sendOTPEmail(
  jobType === "sendAdminApprovalOTP" ? emailJob.recipient : email,
  otp,
  ["sendForgotPasswordOTP", "sendAdminForgotPasswordOTP"].includes(jobType)
    ? "forgotPassword"
    : "verification",
  ["sendOTP", "sendForgotPasswordOTP"].includes(jobType) ? 10 : 2
);
}
    // 6. Mark job completed only if we still own its lock
    const completed = await EmailJob.updateOne(
      {
        _id: emailJob._id,
        status: "processing",
        lockToken,
        lockedUntil: { $gt: new Date() },
      },
      {
        $set: {
          status: "completed",
          completedAt: new Date(),
          deleteAt: new Date(),
          lockedAt: null,
          lockedUntil: null,
          lockToken: null,
          lastError: null,
        },
      }
    );

    if (completed.modifiedCount !== 1) {
      console.error(
        "Email sent, but MongoDB completion lock was lost:",
        jobId
      );
    }

  } catch (error) {
    const attempts = emailJob.attempts;
    const now = new Date();

    const isExpired = [
  "OTP_EXPIRED_OR_REPLACED",
  "EMAIL_JOB_EXPIRED",
].includes(error.code);
    const isFinalAttempt =
      attempts >= emailJob.maxAttempts;

    const delayMinutes = Math.min(
      2 ** attempts,
      60
    );

    const update = isExpired
      ? {
          $set: {
            status: "expired",
            expiredAt: now,
            deleteAt: getDeleteDate(),
            lastError: error.message,
            lockedAt: null,
            lockedUntil: null,
            lockToken: null,
          },
        }
      : isFinalAttempt
      ? {
          $set: {
            status: "failed",
            failedAt: now,
            deleteAt: getDeleteDate(),
            lastError: error.message,
            lockedAt: null,
            lockedUntil: null,
            lockToken: null,
          },
        }
      : {
          $set: {
            status: "pending",
            nextAttemptAt: new Date(
              now.getTime() + delayMinutes * 60 * 1000
            ),
            lastError: error.message,
            lockedAt: null,
            lockedUntil: null,
            lockToken: null,
          },
        };

    await EmailJob.updateOne(
      {
        _id: emailJob._id,
        status: "processing",
        lockToken,
        lockedUntil: { $gt: new Date() },
      },
      update
    );

    console.error(
      `OTP email processing failed (${jobId}):`,
      error.message
    );

    // BullMQ job will be removed.
    // MongoDB dispatcher will manage the next retry.
  }
  finally {
  clearInterval(lockRenewal);
}
};

const startEmailWorker = async () => {
  try {
    // 1. Connect MongoDB first
    await connectDB();

    // 2. Start BullMQ worker
    const emailWorker = new Worker(
      "emailQueue",
      async (job) => {
     if (
  [
    "sendOTP",
    "sendForgotPasswordOTP",
    "sendAdminOTP",
    "sendAdminApprovalOTP",
    "sendAdminForgotPasswordOTP",
    "adminLoginLockoutAlert",
    "sendOrderStatus",
    "sendInvoice",
  ].includes(job.name)
) {
  await processOTPEmail(job);
} else {
  throw new Error(`Unsupported email job: ${job.name}`);
}
      },
      {
        connection: redisConnection,
        concurrency: 5,
        lockDuration: LOCK_MINUTES * 60 * 1000,
      }
    );

    emailWorker.on("completed", (job) => {
      console.log(`BullMQ job completed: ${job.id}`);
    });

    emailWorker.on("failed", (job, error) => {
      console.error(
        `BullMQ job failed (${job?.id}):`,
        error.message
      );
    });

    emailWorker.on("error", (error) => {
      console.error("EMAIL WORKER ERROR:", error);
    });

    console.log("Email Worker started successfully.");

  } catch (error) {
    console.error(
      "EMAIL WORKER STARTUP FAILED:",
      error
    );

    process.exit(1);
  }

};

startEmailWorker();
