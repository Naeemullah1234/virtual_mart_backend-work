
const EmailJob = require("../models/emailJob.model");
const { encryptPayload } = require("../utils/emailPayloadEncryption");

const createEmailJob = async ({
  jobId,
  type,
  recipient,
  payload,
  jobExpiresAt = null,
  maxAttempts = 5,
  session = null,
}) => {
  if (
  typeof jobId !== "string" ||
  !jobId.trim() ||
  typeof type !== "string" ||
  !type.trim() ||
  typeof recipient !== "string" ||
  !recipient.trim() ||
  !payload ||
  typeof payload !== "object" ||
  Array.isArray(payload)
) {
  throw new Error("Invalid or missing email job data.");
}

  const normalizedRecipient = recipient.trim().toLowerCase();
  const encryptedPayload = encryptPayload(payload);

  const emailJobData = {
    jobId,
    type,
    recipient: normalizedRecipient,
    payloadEncrypted: encryptedPayload,
    jobExpiresAt,
    maxAttempts,
    status: "pending",
    nextAttemptAt: new Date(),
  };

  try {
    const emailJob = session
      ? await new EmailJob(emailJobData).save({ session })
      : await EmailJob.create(emailJobData);

    return {
      created: true,
      jobId: emailJob.jobId,
      status: emailJob.status,
    };
  } catch (error) {
    if (error.code === 11000 && !session) {
      const existingJob = await EmailJob.findOne({ jobId })
        .select("jobId status");

      if (existingJob) {
        return {
          created: false,
          duplicate: true,
          jobId: existingJob.jobId,
          status: existingJob.status,
        };
      }
    }

    throw error;
  }
};

module.exports = { createEmailJob };
