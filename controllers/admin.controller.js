const Admin = require("../models/admin.model");
const Customer = require("../models/customer.model");
const PendingAdminRegistration = require("../models/pendingAdminRegistration.model");
const PendingAdminDeletion = require("../models/pendingAdminDeletion.model");
const User = require("../models/user.model");
const PendingCustomerRegistration = require("../models/pendingCustomerRegistration.model");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const {validateName,validateEmail,validatePhone,validatePassword,} = require("../validators/admin.validator");
const {generateOTP,getOTPExpiry,} = require("../utils/otp");
const { hashOTP } = require("../utils/otpHash");
const { createEmailJob } = require("../services/emailJob.service");
const AdminSetup = require("../models/adminSetup.model");
const { verifyAdminSetupKey } = require("../utils/adminSetup");
const {generateTOTPSetup,regenerateTOTPQRCode,verifyTOTP, verifyTOTPWithStep,} = require("../utils/adminTotp");
const { encryptTOTPSecret, decryptTOTPSecret } = require("../utils/totpEncryption");
const mongoose = require("mongoose");


const createAdmin = async (req, res) => {
  try {
    
       
const adminCount = await Admin.countDocuments();

// First Admin setup security
if (adminCount === 0) {
  const { setupKey } = req.body;

 const setupCompleted = await AdminSetup.findOne({
  setupName: "first-admin",
  $or: [
    { isCompleted: true },
    { setupKeyDisabled: true },
  ],
});

if (setupCompleted) {
  return res.status(403).json({
    success: false,
    message: "First Admin setup key has already been used.",
  });
}

  if (!verifyAdminSetupKey(setupKey)) {
    return res.status(403).json({
      success: false,
      message: "Invalid Admin setup key.",
    });
  }
}

// Second Admin onward
else {
  if (!req.admin) {
    return res.status(403).json({
      success: false,
      message: "Authentication required.",
    });
  }

  const firstAdminSetup = await AdminSetup.findOne({
    setupName: "first-admin",
    isCompleted: true,
  });

  if (
    !firstAdminSetup ||
    String(firstAdminSetup.adminId) !== String(req.admin._id)
  ) {
    return res.status(403).json({
      success: false,
      message: "Only the Super Admin can register another Admin.",
    });
  }
}

const {firstName,lastName,email,phone,password,avatar,} = req.body;



    // --------------------------------
    // Required Fields
    // --------------------------------

    if (!firstName ||!lastName ||!email ||!phone ||!password
    ) {
      return res.status(400).json({
        success: false,
        message: "Please fill all required fields.",
      });
    }

    // --------------------------------
    // Name Validation
    // --------------------------------

    const firstNameError = validateName(firstName, "First name");

    if (firstNameError) {
      return res.status(400).json({
        success: false,
        message: firstNameError,
      });
    }

    const lastNameError = validateName(lastName, "Last name");

    if (lastNameError) {
      return res.status(400).json({
        success: false,
        message: lastNameError,
      });
    }

    const emailError = validateEmail(email);

    if (emailError) {
      return res.status(400).json({
        success: false,
        message: emailError,
      });
    }

    const phoneError = validatePhone(phone);

    if (phoneError) {
      return res.status(400).json({
        success: false,
        message: phoneError,
      });
    }

    const passwordError = validatePassword(password);

    if (passwordError) {
      return res.status(400).json({
        success: false,
        message: passwordError,
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = phone.trim();


      const [existingCustomer, existingUser, existingPendingCustomer] =
  await Promise.all([
    Customer.findOne({
      $or: [
        { email: normalizedEmail },
        { phone: normalizedPhone },
      ],
    }),

    User.findOne({
      role: "customer",
      $or: [
        { email: normalizedEmail },
        { phone: normalizedPhone },
      ],
    }),

    PendingCustomerRegistration.findOne({
      $or: [
        { email: normalizedEmail },
        { phone: normalizedPhone },
      ],
    }),
  ]);

if (existingCustomer || existingUser || existingPendingCustomer) {
  return res.status(400).json({
    success: false,
    message: "Customer email or phone number cannot be used for an Admin account.",
  });
}


  const existingName = await Admin.findOne({
  firstName: firstName.trim(),
  lastName: lastName.trim(),
}).collation({ locale: "en", strength: 2 });

if (existingName) {
  return res.status(400).json({
    success: false,
    message: "Admin with this full name already exists.",
  });
}

    const existingEmail = await Admin.findOne({
      email: normalizedEmail,
    });

    if (existingEmail) {
      return res.status(400).json({
        success: false,
        message: "Email already exists.",
      });
    }

    const existingPhone = await Admin.findOne({
      phone: normalizedPhone,
    });

    if (existingPhone) {
      return res.status(400).json({
        success: false,
        message: "Phone number already exists.",
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // --------------------------------
    // Generate OTP
    // --------------------------------


const otp = generateOTP();
const otpExpiresAt = new Date(Date.now() + 2 * 60 * 1000);

let approvalOtp = null;
let approvalOtpExpiresAt = null;
let firstAdmin = null;

if (adminCount > 0) {
  const setup = await AdminSetup.findOne({
    setupName: "first-admin",
    isCompleted: true,
  });

  firstAdmin = setup?.adminId
    ? await Admin.findById(setup.adminId)
    : null;

 if (
  !firstAdmin ||
  !firstAdmin.isVerified ||
  firstAdmin.isBlocked ||
  !firstAdmin.isTotpEnabled
) {
  return res.status(403).json({
    success: false,
    message: "First Admin is not authorized to register another Admin.",
  });
}

  approvalOtp = generateOTP();
  approvalOtpExpiresAt = new Date(Date.now() + 2 * 60 * 1000);
}


   const existingPending = await PendingAdminRegistration.findOne({
  expiresAt: { $gt: new Date() },
  $or: [
    { email: normalizedEmail },
    { phone: normalizedPhone },
    {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
    },
  ],
}).collation({ locale: "en", strength: 2 });



if (existingPending) {
  return res.status(409).json({
    success: false,
    message: "A registration request for this email is already pending.",
  });
}

// Remove expired pending registration if TTL cleanup has not run yet
    
  const now = new Date();

await PendingAdminRegistration.deleteMany({
  expiresAt: { $lte: now },
  $or: [
    { email: normalizedEmail },
    { phone: normalizedPhone },
    {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
    },
  ],
}).collation({ locale: "en", strength: 2 });


const pendingRegistration = await PendingAdminRegistration.create({
  firstName: firstName.trim(),
  lastName: lastName.trim(),
  email: normalizedEmail,
  phone: normalizedPhone,
  password: hashedPassword,
  avatar: avatar || "",
  createdBy: adminCount === 0 ? null : req.admin._id,
 registrationType: adminCount === 0 ? "firstAdmin" : "adminCreated",
  otpHash: hashOTP(otp),
  otpExpiresAt,
  otpAttempts: 0,
  approvalOtpHash: approvalOtp ? hashOTP(approvalOtp) : null,
approvalOtpExpiresAt,
approvalOtpAttempts: 0,
approvalTotpAttempts: 0,
approvalOtpResendAvailableAt: approvalOtp
  ? new Date(Date.now() + 60 * 1000)
  : null,
  otpResendAvailableAt: new Date(Date.now() + 60 * 1000),
  expiresAt: new Date(Date.now() + 15 * 60 * 1000),
});

// Reserve First Admin registration atomically
 
if (adminCount === 0) {
  try {
    // Ensure First Admin setup record exists
    await AdminSetup.findOneAndUpdate(
      { setupName: "first-admin" },
      {
        $setOnInsert: {
          setupName: "first-admin",
          isCompleted: false,
          pendingRegistrationId: null,
          setupStartedAt: null,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      }
    );

    // Atomically claim the existing setup record
    const reservationNow = new Date();

    const reservation = await AdminSetup.findOneAndUpdate(
      {
        setupName: "first-admin",
        isCompleted: { $ne: true },
        $or: [
          { pendingRegistrationId: null },
          {
            setupStartedAt: {
              $lte: new Date(
                reservationNow.getTime() - 16 * 60 * 1000
              ),
            },
          },
        ],
      },
      {
        $set: {
          pendingRegistrationId: pendingRegistration._id,
          setupStartedAt: reservationNow,
        },
      },
      {
        new: true,
      }
    );

    if (!reservation) {
      await PendingAdminRegistration.deleteOne({
        _id: pendingRegistration._id,
      });

      return res.status(409).json({
        success: false,
        message: "Another First Admin registration is already pending.",
      });
    }
  } catch (error) {
    await PendingAdminRegistration.deleteOne({
      _id: pendingRegistration._id,
    });

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Another First Admin registration is already pending.",
      });
    }

    throw error;
  }
}



const session = await mongoose.startSession();

try {
  await session.withTransaction(async () => {
    await createEmailJob({
      jobId: crypto.randomUUID(),
      type: "sendAdminOTP",
      recipient: normalizedEmail,
      payload: {
        email: normalizedEmail,
        otp,
      },
      jobExpiresAt: otpExpiresAt,
      maxAttempts: 5,
      session,
    });

    if (approvalOtp && firstAdmin) {
      await createEmailJob({
        jobId: crypto.randomUUID(),
        type: "sendAdminApprovalOTP",
        recipient: firstAdmin.email,
        payload: {
          email: normalizedEmail,
          otp: approvalOtp,
        },
        jobExpiresAt: approvalOtpExpiresAt,
        maxAttempts: 5,
        session,
      });
    }
  });
} catch (emailError) {
  await PendingAdminRegistration.deleteOne({
    _id: pendingRegistration._id,
  });

  if (adminCount === 0) {
    await AdminSetup.updateOne(
      {
        setupName: "first-admin",
        pendingRegistrationId: pendingRegistration._id,
      },
      {
        $set: {
          pendingRegistrationId: null,
          setupStartedAt: null,
        },
      }
    );
  }

  throw emailError;
} finally {
  await session.endSession();
}



    // --------------------------------
    // Success
    // --------------------------------

    return res.status(200).json({
      success: true,
      message: adminCount > 0
  ? "Verification OTP has been sent to the new Admin, and approval OTP has been sent to the Main Admin."
  : "First Admin verification OTP is being processed.",
      email: normalizedEmail,
    });

  } catch (error) {
    console.log("CREATE ADMIN ERROR:", error);

    if (error.code === 11000) {
  return res.status(409).json({
    success: false,
    message: "An Admin registration with this email, phone, or full name already exists.",
  });
}

    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};


const verifyAdminOTP = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required.",
      });
    }

    const { email, otp } = req.body;

    if (
  typeof email !== "string" ||
  typeof otp !== "string" ||
   validateEmail(email) !== null ||
  !/^\d{6}$/.test(otp.trim())
) {
      return res.status(400).json({
        success: false,
        message: "Valid email and OTP are required.",
      });
    }

    if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  console.error("ADMIN_TOTP_CHALLENGE_SECRET is not configured.");

  return res.status(500).json({
    success: false,
    message: "Server configuration error.",
  });
}

    // Only First Admin can verify registration
    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
    });


    if (
  !setup?.adminId ||
  String(setup.adminId) !== String(req.admin._id) ||
  !req.admin.isTotpEnabled
) {
  return res.status(403).json({
    success: false,
    message: "Only an authorized First Admin with enabled Authenticator can verify registrations.",
  });
}

    

    const pendingAdmin = await PendingAdminRegistration.findOne({
      email: email.trim().toLowerCase(),
      registrationType: "adminCreated",
      createdBy: req.admin._id,
      expiresAt: { $gt: new Date() },
    });

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "Pending Admin registration not found or expired.",
      });
    }

    // Both First Admin approval verifications are mandatory
    if (
      !pendingAdmin.approvalVerifiedAt ||
      !pendingAdmin.approvalTotpVerifiedAt
    ) {
      return res.status(403).json({
        success: false,
        message: "First Admin email OTP and Authenticator approval are required.",
      });
    }

    if (pendingAdmin.emailOtpVerifiedAt) {
      return res.status(409).json({
        success: false,
        message: "New Admin email is already verified.",
      });
    }

    if (
      !pendingAdmin.otpExpiresAt ||
      pendingAdmin.otpExpiresAt <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Email OTP expired.",
      });
    }

    if ((pendingAdmin.otpAttempts || 0) >= 3) {
      await PendingAdminRegistration.deleteOne({
  _id: pendingAdmin._id,
  emailOtpVerifiedAt: null,
  otpHash: pendingAdmin.otpHash,
  otpAttempts: { $gte: 3 },
});
      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts reached. Please signup again.",
      });
    }

    
if (hashOTP(otp.trim()) !== pendingAdmin.otpHash) {
  const failedAttempt = await PendingAdminRegistration.findOneAndUpdate(
    {
      _id: pendingAdmin._id,
      emailOtpVerifiedAt: null,
      otpHash: pendingAdmin.otpHash,
      otpExpiresAt: { $gt: new Date() },
      expiresAt: { $gt: new Date() },
      otpAttempts: { $lt: 3 },
    },
    {
      $inc: { otpAttempts: 1 },
    },
    { new: true }
  );

  if (!failedAttempt) {
    return res.status(409).json({
      success: false,
      message: "OTP expired, already used, or maximum attempts reached.",
    });
  }

  if (failedAttempt.otpAttempts >= 3) {
    await PendingAdminRegistration.deleteOne({
      _id: pendingAdmin._id,
      emailOtpVerifiedAt: null,
      otpAttempts: { $gte: 3 },
    });

    return res.status(429).json({
      success: false,
      message: "Maximum OTP attempts reached. Please signup again.",
    });
  }

  return res.status(400).json({
    success: false,
    message: "Invalid email OTP.",
    remainingAttempts: 3 - failedAttempt.otpAttempts,
  });
}


    // Check customer email and phone
    const existingCustomer = await Customer.findOne({
      $or: [
        { email: pendingAdmin.email },
        { phone: pendingAdmin.phone },
      ],
    });

    if (existingCustomer) {
      await PendingAdminRegistration.deleteOne({
        _id: pendingAdmin._id,
      });

      return res.status(400).json({
        success: false,
        message: "This email or phone is already registered as a Customer.",
      });
    }

    // Atomically mark email OTP as verified

    const enrollmentChallengeId = crypto.randomUUID();

const verifiedPending = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    registrationType: "adminCreated",
    createdBy: req.admin._id,
    approvalVerifiedAt: { $ne: null },
    approvalTotpVerifiedAt: { $ne: null },
    emailOtpVerifiedAt: null,
    otpHash: hashOTP(otp.trim()),
    otpExpiresAt: { $gt: new Date() },
    expiresAt: { $gt: new Date() },
    otpAttempts: { $lt: 3 },
    totpVerifiedAt: null,
  },
  {
    $set: {
      emailOtpVerifiedAt: new Date(),
      otpHash: null,
      otpExpiresAt: null,
      totpEnrollmentChallengeId: enrollmentChallengeId,
    },
  },
  { new: true }
);

if (!verifiedPending) {
  return res.status(409).json({
    success: false,
    message: "Email OTP already used, expired, or enrollment unavailable.",
  });
}

const enrollmentToken = jwt.sign(
  {
    id: verifiedPending._id,
    role: "admin",
    purpose: "admin-created-totp-enrollment",
    createdBy: req.admin._id,
    challengeId: enrollmentChallengeId,
  },
  process.env.ADMIN_TOTP_CHALLENGE_SECRET,
  { expiresIn: "10m", algorithm: "HS256" }
);

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Email verified. New Admin must complete Authenticator setup.",
      requiresTOTPSetup: true,
      enrollmentToken,
    });

  } catch (error) {
    console.log("VERIFY ADMIN OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const setupCreatedAdminTOTP = async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Enrollment token is required.",
      });
    }

if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  return res.status(500).json({
    success: false,
    message: "Server configuration error.",
  });
}

let decoded;

try {
  decoded = jwt.verify(
    authHeader.split(" ")[1],
    process.env.ADMIN_TOTP_CHALLENGE_SECRET,
    { algorithms: ["HS256"] }
  );
} catch (error) {
  return res.status(401).json({
    success: false,
    message: "Invalid or expired enrollment token.",
  });
}

    if (
     decoded.role !== "admin" ||
decoded.purpose !== "admin-created-totp-enrollment" ||
!decoded.id ||
!decoded.createdBy ||
typeof decoded.challengeId !== "string"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid enrollment token.",
      });
    }

    const pendingAdmin = await PendingAdminRegistration.findOne({
      _id: decoded.id,
      registrationType: "adminCreated",
      createdBy: decoded.createdBy,
      emailOtpVerifiedAt: { $ne: null },
      approvalVerifiedAt: { $ne: null },
      approvalTotpVerifiedAt: { $ne: null },
      expiresAt: { $gt: new Date() },
    }).select("+totpSecretEncrypted +totpEnrollmentChallengeId")

    if (!pendingAdmin) {
  return res.status(404).json({
    success: false,
    message: "Pending Admin registration not found or expired.",
  });
}

if (
  pendingAdmin.totpEnrollmentChallengeId !== decoded.challengeId
) {
  return res.status(401).json({
    success: false,
    message: "Enrollment session expired. Please login again.",
  });
}
    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
      adminId: pendingAdmin.createdBy,
    });

    if (!setup) {
      return res.status(403).json({
        success: false,
        message: "First Admin authorization is invalid.",
      });
    }

    const firstAdmin = await Admin.findById(setup.adminId);

    if (
  !firstAdmin ||
  !firstAdmin.isVerified ||
  firstAdmin.isBlocked ||
  !firstAdmin.isTotpEnabled
) {
      return res.status(403).json({
        success: false,
        message: "First Admin is not authorized.",
      });
    }

    if (pendingAdmin.totpVerifiedAt) {
      return res.status(400).json({
        success: false,
        message: "Authenticator has already been verified.",
      });
    }

   if (pendingAdmin.totpSecretEncrypted) {
  const existingSecret = decryptTOTPSecret(
    pendingAdmin.totpSecretEncrypted
  );

  const qrCode = await regenerateTOTPQRCode(
    pendingAdmin.email,
    existingSecret
  );

  res.set("Cache-Control", "no-store");

  return res.status(200).json({
    success: true,
    message: "Existing Authenticator QR code retrieved.",
    qrCode,
    manualEntryKey: existingSecret,
  });
}

    const { secret, qrCode } = await generateTOTPSetup(
      pendingAdmin.email
    );

    const savedPending = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    totpEnrollmentChallengeId: decoded.challengeId,
    totpSecretEncrypted: null,
    totpVerifiedAt: null,
    expiresAt: { $gt: new Date() },
  },
  {
    $set: {
      totpSecretEncrypted: encryptTOTPSecret(secret),
    },
  },
  { new: true }
);

if (!savedPending) {
  return res.status(409).json({
    success: false,
    message: "Authenticator setup already started. Please try again.",
  });
}

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Scan this QR code with Google Authenticator.",
      qrCode,
      manualEntryKey: secret,
    });

  } catch (error) {
    console.error("CREATED ADMIN TOTP SETUP ERROR:", error);

   return res.status(500).json({
  success: false,
  message: "Server Error.",
});
  }
};

const verifyCreatedAdminTOTP = async (req, res) => {
  try {
    const { token } = req.body;

    if (typeof token !== "string" || !/^\d{6}$/.test(token)) {
      return res.status(400).json({
        success: false,
        message: "Valid 6-digit Authenticator code is required.",
      });
    }

    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Enrollment token is required.",
      });
    }

   if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  console.error("ADMIN_TOTP_CHALLENGE_SECRET is not configured.");

  return res.status(500).json({
    success: false,
    message: "Server configuration error.",
  });
}

let decoded;

try {
  decoded = jwt.verify(
    authHeader.split(" ")[1],
    process.env.ADMIN_TOTP_CHALLENGE_SECRET,
    { algorithms: ["HS256"] }
  );
} catch (error) {
  return res.status(401).json({
    success: false,
    message: "Invalid or expired enrollment token.",
  });
}

    if (
    decoded.role !== "admin" ||
decoded.purpose !== "admin-created-totp-enrollment" ||
!decoded.id ||
!decoded.createdBy ||
typeof decoded.challengeId !== "string"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid enrollment token.",
      });
    }

    const pendingAdmin = await PendingAdminRegistration.findOne({
      _id: decoded.id,
      registrationType: "adminCreated",
      createdBy: decoded.createdBy,
      emailOtpVerifiedAt: { $ne: null },
      approvalVerifiedAt: { $ne: null },
      approvalTotpVerifiedAt: { $ne: null },
      expiresAt: { $gt: new Date() },
   }).select("+totpSecretEncrypted +totpAttempts +totpEnrollmentChallengeId");

    if (!pendingAdmin || !pendingAdmin.totpSecretEncrypted) {
      return res.status(404).json({
        success: false,
        message: "Pending Admin TOTP setup not found or expired.",
      });
    }

   const totpAlreadyVerified = Boolean(pendingAdmin.totpVerifiedAt);

   if (
  !totpAlreadyVerified &&
  pendingAdmin.totpEnrollmentChallengeId !== decoded.challengeId
) {
  return res.status(401).json({
    success: false,
    message: "Enrollment session expired. Please login again.",
  });
}


    if ((pendingAdmin.totpAttempts || 0) >= 3) {
  await PendingAdminRegistration.deleteOne({
    _id: pendingAdmin._id,
  });

  return res.status(429).json({
    success: false,
    message: "Maximum Authenticator attempts reached. Please register again.",
  });
}

    // Confirm First Admin is still authorized
    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
      adminId: pendingAdmin.createdBy,
    });

    const firstAdmin = setup
      ? await Admin.findById(setup.adminId)
      : null;

    if (
      !firstAdmin ||
      !firstAdmin.isVerified ||
      firstAdmin.isBlocked ||
      !firstAdmin.isTotpEnabled
    ) {
      return res.status(403).json({
        success: false,
        message: "First Admin authorization is invalid.",
      });
    }

    // Verify new Admin's Authenticator code
    
     if (!totpAlreadyVerified) {
  const secret = decryptTOTPSecret(
    pendingAdmin.totpSecretEncrypted
  );

  const verifiedStep = verifyTOTPWithStep(secret, token);

if (verifiedStep === null) {

    const failedAttempt = await PendingAdminRegistration.findOneAndUpdate(
      {
        _id: pendingAdmin._id,
        totpVerifiedAt: null,
        totpAttempts: { $lt: 3 },
        totpEnrollmentChallengeId: decoded.challengeId,
        expiresAt: { $gt: new Date() },
      },
      {
        $inc: { totpAttempts: 1 },
      },
      { new: true }
    ).select("+totpAttempts");

    if (!failedAttempt) {
      return res.status(409).json({
        success: false,
        message: "Authenticator verification is no longer available.",
      });
    }

    if (failedAttempt.totpAttempts >= 3) {
      await PendingAdminRegistration.deleteOne({
        _id: pendingAdmin._id,
        totpVerifiedAt: null,
        totpAttempts: { $gte: 3 },
      });

      return res.status(429).json({
        success: false,
        message: "Maximum Authenticator attempts reached. Please register again.",
      });
    }

    return res.status(400).json({
      success: false,
      message: "Invalid Authenticator code.",
      remainingAttempts: 3 - failedAttempt.totpAttempts,
    });
  }
    

       const claimedPending = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    totpVerifiedAt: null,
    totpAttempts: { $lt: 3 },
    lastTotpStep: { $lt: verifiedStep },
    totpEnrollmentChallengeId: decoded.challengeId,
    expiresAt: { $gt: new Date() },
  },
  {
    $set: {
      totpVerifiedAt: new Date(),
      totpEnrollmentChallengeId: null,
      lastTotpStep: verifiedStep,
    },
  },
  { new: true }
);
  

  if (!claimedPending) {
    const latestPending = await PendingAdminRegistration.findById(
      pendingAdmin._id
    );

    if (!latestPending?.totpVerifiedAt) {
      return res.status(409).json({
        success: false,
        message: "Authenticator verification is no longer available.",
      });
    }
  }
}
    const now = new Date();

let admin = await Admin.findOne({
  email: pendingAdmin.email,
}).select("+totpSecret");

if (admin) {
  if (
    admin.phone !== pendingAdmin.phone ||
    admin.firstName !== pendingAdmin.firstName ||
    admin.lastName !== pendingAdmin.lastName ||
    admin.password !== pendingAdmin.password ||
    admin.role !== "admin" ||
    !admin.isVerified ||
    admin.isBlocked ||
    !admin.isTotpEnabled ||
    admin.totpSecret !== pendingAdmin.totpSecretEncrypted
  ) {
    return res.status(409).json({
      success: false,
      message: "An existing Admin account conflicts with this registration.",
    });
  }
} else {
  try {
    admin = await Admin.create({
      firstName: pendingAdmin.firstName,
      lastName: pendingAdmin.lastName,
      email: pendingAdmin.email,
      phone: pendingAdmin.phone,
      password: pendingAdmin.password,
      avatar: pendingAdmin.avatar,
      role: "admin",
      isVerified: true,
      totpSecret: pendingAdmin.totpSecretEncrypted,
      isTotpEnabled: true,
      totpEnabledAt: now,
      lastTotpLoginStep: pendingAdmin.lastTotpStep,
    });
  } catch (error) {
    if (error.code !== 11000) {
      throw error;
    }

    admin = await Admin.findOne({
      email: pendingAdmin.email,
    }).select("+totpSecret");

   if (
  !admin ||
  admin.phone !== pendingAdmin.phone ||
  admin.firstName !== pendingAdmin.firstName ||
  admin.lastName !== pendingAdmin.lastName ||
  admin.password !== pendingAdmin.password ||
  admin.role !== "admin" ||
  !admin.isVerified ||
  admin.isBlocked ||
  !admin.isTotpEnabled ||
  admin.totpSecret !== pendingAdmin.totpSecretEncrypted
) {
      throw error;
    }
  }
}

    await PendingAdminRegistration.deleteOne({
      _id: pendingAdmin._id,
    });

    return res.status(201).json({
      success: true,
      message: "Admin created successfully. Authenticator is enabled.",
      admin: {
        id: admin._id,
        firstName: admin.firstName,
        lastName: admin.lastName,
        email: admin.email,
        phone: admin.phone,
        role: admin.role,
        isVerified: admin.isVerified,
        isTotpEnabled: admin.isTotpEnabled,
      },
    });

  } catch (error) {
    console.error("VERIFY CREATED ADMIN TOTP ERROR:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Admin email, phone or name already exists.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const resendAdminApprovalOTP = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
      adminId: req.admin._id,
    });

    if (!setup || !req.admin.isTotpEnabled) {
  return res.status(403).json({
    success: false,
    message: "Only an authorized Super Admin with enabled Authenticator can resend approval OTP.",
  });
}

    const { email } = req.body;

    if (!email || typeof email !== "string") {
      return res.status(400).json({
        success: false,
        message: "Valid Admin email is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const now = new Date();

    const pendingAdmin = await PendingAdminRegistration.findOne({
      email: normalizedEmail,
      createdBy: req.admin._id,
      registrationType: "adminCreated",
      approvalVerifiedAt: null,
      expiresAt: { $gt: now },
    });

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "Pending Admin registration not found.",
      });
    }

    const otp = generateOTP();
    const otpExpiresAt = new Date(now.getTime() + 2 * 60 * 1000);
    const resendAvailableAt = new Date(now.getTime() + 60 * 1000);

    const previousOTP = {
  hash: pendingAdmin.approvalOtpHash,
  expiresAt: pendingAdmin.approvalOtpExpiresAt,
  attempts: pendingAdmin.approvalOtpAttempts,
  resendAvailableAt: pendingAdmin.approvalOtpResendAvailableAt,
  totpAttempts: pendingAdmin.approvalTotpAttempts,
};

    const updatedPending = await PendingAdminRegistration.findOneAndUpdate(
      {
        _id: pendingAdmin._id,
        approvalVerifiedAt: null,
        expiresAt: { $gt: now },
        $or: [
          { approvalOtpResendAvailableAt: null },
          { approvalOtpResendAvailableAt: { $lte: now } },
        ],
      },
      {
        $set: {
          approvalOtpHash: hashOTP(otp),
          approvalOtpExpiresAt: otpExpiresAt,
          approvalOtpAttempts: 0,
          approvalOtpResendAvailableAt: resendAvailableAt,
          approvalTotpAttempts: 0,
        },
      },
      { new: true }
    );

    if (!updatedPending) {
      return res.status(429).json({
        success: false,
        message: "Please wait before requesting another OTP.",
      });
    }

    try {
  await createEmailJob({
    jobId: crypto.randomUUID(),
    type: "sendAdminApprovalOTP",
    recipient: req.admin.email,
    payload: {
      email: normalizedEmail,
      otp,
    },
    jobExpiresAt: otpExpiresAt,
    maxAttempts: 5,
  });
} catch (error) {
  await PendingAdminRegistration.updateOne(
   {
  _id: updatedPending._id,
  approvalOtpHash: hashOTP(otp),
  approvalOtpExpiresAt: otpExpiresAt,
},
    {
      $set: {
        approvalOtpHash: previousOTP.hash,
        approvalOtpExpiresAt: previousOTP.expiresAt,
        approvalOtpAttempts: previousOTP.attempts,
        approvalTotpAttempts: previousOTP.totpAttempts,
        approvalOtpResendAvailableAt: previousOTP.resendAvailableAt,
      },
    }
  );

  throw error;
}

    return res.status(200).json({
      success: true,
      message: "Approval OTP resend is being processed.",
    });

  } catch (error) {
    console.log("RESEND ADMIN APPROVAL OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};

const verifyAdminApprovalOTP = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required.",
      });
    }

    const { email, otp, totpToken } = req.body;

   if (
  typeof email !== "string" ||
  typeof otp !== "string" ||
  typeof totpToken !== "string" ||
  validateEmail(email) !== null ||
  !/^\d{6}$/.test(otp.trim()) ||
  !/^\d{6}$/.test(totpToken.trim())
) {
      return res.status(400).json({
        success: false,
        message: "Email, approval OTP and 6-digit Authenticator code are required.",
      });
    }

    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
    });

    if (!setup?.adminId || String(setup.adminId) !== String(req.admin._id)) {
      return res.status(403).json({
        success: false,
        message: "Only First Admin can approve registrations.",
      });
    }

    const firstAdmin = await Admin.findById(setup.adminId)
      .select("+totpSecret +lastTotpApprovalStep");

     if (
  !firstAdmin ||
  !firstAdmin.isVerified ||
  firstAdmin.isBlocked ||
  !firstAdmin.isTotpEnabled ||
  !firstAdmin.totpSecret
) {
      return res.status(403).json({
        success: false,
        message: "First Admin Authenticator is not enabled.",
      });
    }

   const pendingAdmin = await PendingAdminRegistration.findOne({
  email: email.trim().toLowerCase(),
  createdBy: req.admin._id,
  registrationType: "adminCreated",
  expiresAt: { $gt: new Date() },
});

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "Pending Admin registration not found.",
      });
    }

    const recordApprovalOtpFailure = async () => {
  return await PendingAdminRegistration.findOneAndUpdate(
    {
      _id: pendingAdmin._id,
      approvalVerifiedAt: null,
      approvalOtpHash: pendingAdmin.approvalOtpHash,
      approvalOtpExpiresAt: { $gt: new Date() },
      approvalOtpAttempts: { $lt: 3 },
      expiresAt: { $gt: new Date() },
    },
    {
      $inc: { approvalOtpAttempts: 1 },
    },
    { new: true }
  );
};

const recordApprovalTotpFailure = async () => {
  return await PendingAdminRegistration.findOneAndUpdate(
    {
      _id: pendingAdmin._id,
      approvalVerifiedAt: null,
      approvalTotpVerifiedAt: null,
      approvalOtpHash: pendingAdmin.approvalOtpHash,
      approvalOtpExpiresAt: { $gt: new Date() },
      approvalTotpAttempts: { $lt: 3 },
      expiresAt: { $gt: new Date() },
    },
    {
      $inc: { approvalTotpAttempts: 1 },
    },
    { new: true }
  );
};

   
const invalidateApprovalOTP = async (attemptField) => {
  await PendingAdminRegistration.updateOne(
    {
      _id: pendingAdmin._id,
      approvalVerifiedAt: null,
      approvalOtpHash: pendingAdmin.approvalOtpHash,
      approvalOtpExpiresAt: { $gt: new Date() },
      [attemptField]: { $gte: 3 },
      expiresAt: { $gt: new Date() },
    },
    {
      $set: {
        approvalOtpHash: null,
        approvalOtpExpiresAt: null,
      },
    }
  );
};


    if (pendingAdmin.approvalVerifiedAt) {
      return res.status(400).json({
        success: false,
        message: "Approval already verified.",
      });
    }

    if (
      !pendingAdmin.approvalOtpExpiresAt ||
      pendingAdmin.approvalOtpExpiresAt <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Approval OTP expired.",
      });
    }

    if ((pendingAdmin.approvalOtpAttempts || 0) >= 3) {
      return res.status(429).json({
        success: false,
        message: "Maximum approval verification attempts reached.",
      });
    }

   if (hashOTP(otp.trim()) !== pendingAdmin.approvalOtpHash) {
      const failed = await recordApprovalOtpFailure();


 if (failed && failed.approvalOtpAttempts >= 3) {
  await invalidateApprovalOTP("approvalOtpAttempts");
}

 if (!failed || failed.approvalOtpAttempts >= 3) {
    return res.status(429).json({
      success: false,
      message: "Maximum approval verification attempts reached.",
    });
  }

  return res.status(400).json({
    success: false,
    message: "Invalid approval OTP.",
    remainingAttempts: 3 - failed.approvalOtpAttempts,
  });
}


if ((pendingAdmin.approvalTotpAttempts || 0) >= 3) {
  return res.status(429).json({
    success: false,
    message: "Maximum Authenticator verification attempts reached.",
  });
}


    // Verify First Admin's own Authenticator code

     const decryptedSecret = decryptTOTPSecret(firstAdmin.totpSecret);
const acceptedStep = verifyTOTPWithStep(decryptedSecret, totpToken.trim());

if (acceptedStep === null) {
  const failed = await recordApprovalTotpFailure();


 if (failed && failed.approvalTotpAttempts >= 3) {
  await invalidateApprovalOTP("approvalTotpAttempts");
}

 if (!failed || failed.approvalTotpAttempts >= 3) {
    return res.status(429).json({
      success: false,
      message: "Maximum approval verification attempts reached.",
    });
  }

  return res.status(400).json({
    success: false,
    message: "Invalid Authenticator code.",
    remainingAttempts: 3 - failed.approvalTotpAttempts,
  });
}

const consumedStep = await Admin.findOneAndUpdate(
  {
    _id: firstAdmin._id,
    isVerified: true,
    isBlocked: false,
    isTotpEnabled: true,
    $or: [
      { lastTotpApprovalStep: { $lt: acceptedStep } },
      { lastTotpApprovalStep: { $exists: false } },
    ],
  },
  {
    $set: { lastTotpApprovalStep: acceptedStep },
  },
  { new: true }
);

if (!consumedStep) {
  return res.status(409).json({
    success: false,
    message: "Authenticator code already used. Please wait for a new code.",
  });
}
    // Both verifications successful
    
     const verifiedAt = new Date();

const approvalClaim = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    approvalVerifiedAt: null,
    approvalOtpHash: hashOTP(otp.trim()),
    approvalOtpExpiresAt: { $gt: verifiedAt },
    approvalOtpAttempts: { $lt: 3 },
    approvalTotpAttempts: { $lt: 3 },
    approvalTotpVerifiedAt: null,
    expiresAt: { $gt: verifiedAt },
  },
  {
    $set: {
      approvalVerifiedAt: verifiedAt,
      approvalTotpVerifiedAt: verifiedAt,
      approvalOtpExpiresAt: null,
      approvalOtpHash: null,
    },
  },
  { new: true }
);

if (!approvalClaim) {
  return res.status(409).json({
    success: false,
    message: "Approval OTP already used or expired. Please try again.",
  });
}

    return res.status(200).json({
      success: true,
      message: "Approval email OTP and Authenticator verified successfully.",
    });

  } catch (error) {
    console.log("VERIFY ADMIN APPROVAL OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};
   

  const processAdminOTPResend = async (pendingAdmin, res) => {
  const now = new Date();
  const otp = generateOTP();
  const otpHash = hashOTP(otp);
  const otpExpiresAt = new Date(now.getTime() + 2 * 60 * 1000);
  const resendAvailableAt = new Date(now.getTime() + 60 * 1000);
  const previousOTP = {
  hash: pendingAdmin.otpHash,
  expiresAt: pendingAdmin.otpExpiresAt,
  attempts: pendingAdmin.otpAttempts,
  resendAvailableAt: pendingAdmin.otpResendAvailableAt,
};

  const updatedPendingAdmin = await PendingAdminRegistration.findOneAndUpdate(
    {
      _id: pendingAdmin._id,
      expiresAt: { $gt: now },
      emailOtpVerifiedAt: null,
      $or: [
        { otpResendAvailableAt: null },
        { otpResendAvailableAt: { $lte: now } },
      ],
    },
    {
      $set: {
        otpHash,
        otpExpiresAt,
        otpAttempts: 0,
        otpResendAvailableAt: resendAvailableAt,
      },
    },
    { new: true }
  );

  if (!updatedPendingAdmin) {
    const currentPending = await PendingAdminRegistration.findById(
      pendingAdmin._id
    );

    if (!currentPending || currentPending.expiresAt <= now) {
      return res.status(404).json({
        success: false,
        message: "Admin signup request not found or expired.",
      });
    }

    const remainingSeconds = currentPending.otpResendAvailableAt
      ? Math.max(
          0,
          Math.ceil(
            (currentPending.otpResendAvailableAt.getTime() - Date.now()) / 1000
          )
        )
      : 0;

    return res.status(429).json({
      success: false,
      message: `Please wait ${remainingSeconds} seconds before requesting another OTP.`,
    });
  }

   try {
  await createEmailJob({
    jobId: crypto.randomUUID(),
    type: "sendAdminOTP",
    recipient: updatedPendingAdmin.email,
    payload: {
      email: updatedPendingAdmin.email,
      otp,
    },
    jobExpiresAt: otpExpiresAt,
    maxAttempts: 5,
  });
} catch (emailError) {
  await PendingAdminRegistration.updateOne(
    {
      _id: updatedPendingAdmin._id,
      otpHash,
    },
    {
      $set: {
        otpHash: previousOTP.hash,
        otpExpiresAt: previousOTP.expiresAt,
        otpAttempts: previousOTP.attempts,
        otpResendAvailableAt: previousOTP.resendAvailableAt,
      },
    }
  );

  throw emailError;
}

  return res.status(200).json({
    success: true,
    message: "Admin verification OTP is being processed.",
  });
};


// First Admin - Public OTP Resend
const resendFirstAdminOTP = async (req, res) => {
  try {
    const { email } = req.body;

  if (typeof email !== "string" || validateEmail(email) !== null) {
  return res.status(400).json({
    success: false,
    message: "Please provide a valid email address.",
  });
}

    const normalizedEmail = email.trim().toLowerCase();

    const pendingAdmin = await PendingAdminRegistration.findOne({
      email: normalizedEmail,
      registrationType: "firstAdmin",
      expiresAt: { $gt: new Date() },
    });

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "First Admin signup request not found or expired.",
      });
    }


    const setupReservation = await AdminSetup.findOne({
  setupName: "first-admin",
  isCompleted: false,
  pendingRegistrationId: pendingAdmin._id,
});

if (!setupReservation) {
  return res.status(403).json({
    success: false,
    message: "First Admin registration reservation is invalid.",
  });
}

    return await processAdminOTPResend(pendingAdmin, res);
  } catch (error) {
    console.log("RESEND FIRST ADMIN OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "OTP could not be processed. Please try again.",
    });
  }
};

// Second and Subsequent Admins - Protected OTP Resend
const resendAdminOTP = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required.",
      });
    }

    const setup = await AdminSetup.findOne({
  setupName: "first-admin",
  isCompleted: true,
  adminId: req.admin._id,
});

if (!setup || !req.admin.isTotpEnabled) {
  return res.status(403).json({
    success: false,
    message: "Only the authorized Super Admin with enabled Authenticator can resend Admin OTP.",
  });
}

    const { email } = req.body;

  if (typeof email !== "string" || validateEmail(email) !== null) {
      return res.status(400).json({
        success: false,
        message: "Email is required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const pendingAdmin = await PendingAdminRegistration.findOne({
      email: normalizedEmail,
      registrationType: "adminCreated",
      createdBy: req.admin._id,
      expiresAt: { $gt: new Date() },
    });

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "Admin signup request not found or unauthorized.",
      });
    }

    return await processAdminOTPResend(pendingAdmin, res);
  } catch (error) {
    console.log("RESEND ADMIN OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "OTP could not be processed. Please try again.",
    });
  }
};

const verifyAdminTOTPSetup = async (req, res) => {
  try {
    const { token } = req.body;

    if (!/^\d{6}$/.test(String(token || ""))) {
      return res.status(400).json({
        success: false,
        message: "Valid 6-digit Authenticator OTP is required.",
      });
    }

    const admin = await Admin.findById(req.admin._id)
  .select("+totpSecret +totpSetupAttempts +totpEnrollmentChallengeId");

    if (!admin || !admin.totpSecret) {
      return res.status(400).json({
        success: false,
        message: "Please setup Authenticator first.",
      });
    }

    if (admin.isTotpEnabled) {
      return res.status(400).json({
        success: false,
        message: "Authenticator is already enabled.",
      });
    }

    const secret = decryptTOTPSecret(admin.totpSecret);

const verifiedStep = verifyTOTPWithStep(secret, token);

if (verifiedStep === null) {
  const failedAttempt = await Admin.findOneAndUpdate(
   {
  _id: admin._id,
  isVerified: true,
  isBlocked: false,
  isTotpEnabled: false,
  totpEnrollmentChallengeId: admin.totpEnrollmentChallengeId,
  totpSecret: admin.totpSecret,
  totpSetupAttempts: { $lt: 3 },
},
    [
      {
        $set: {
          totpSetupAttempts: {
            $add: [
              { $ifNull: ["$totpSetupAttempts", 0] },
              1,
            ],
          },
        },
      },
    ],
    { new: true }
  ).select("+totpSetupAttempts");

  if (!failedAttempt || failedAttempt.totpSetupAttempts >= 3) {

   await Admin.updateOne(
{
  _id: admin._id,
  isTotpEnabled: false,
  totpEnrollmentChallengeId: admin.totpEnrollmentChallengeId,
  totpSecret: admin.totpSecret,
  totpSetupAttempts: { $gte: 3 },
},
  {
    $set: {
      totpSecret: null,
      totpSetupAttempts: 0,
      totpEnrollmentChallengeId: null,
    },
  }
);

    return res.status(400).json({
      success: false,
      message: "3 attempts exceeded. Please setup Authenticator again.",
    });
  }

  return res.status(400).json({
    success: false,
    message: "Invalid Authenticator OTP.",
    remainingAttempts: 3 - failedAttempt.totpSetupAttempts,
  });
}

    const activatedAdmin = await Admin.findOneAndUpdate(
  {
  _id: admin._id,
  isVerified: true,
  isBlocked: false,
  totpEnrollmentChallengeId: admin.totpEnrollmentChallengeId,
  totpSecret: admin.totpSecret,
  isTotpEnabled: false,
  totpSetupAttempts: { $lt: 3 },
    $or: [
  { lastTotpLoginStep: { $lt: verifiedStep } },
  { lastTotpLoginStep: { $exists: false } },
  { lastTotpLoginStep: null },
],
  },
  {
    $set: {
      isTotpEnabled: true,
      totpEnabledAt: new Date(),
      totpSetupAttempts: 0,
      totpEnrollmentChallengeId: null,
      lastTotpLoginStep: verifiedStep,
    },
  },
  { new: true }
);

if (!activatedAdmin) {
  return res.status(409).json({
    success: false,
    message: "Authenticator enrollment expired. Please try again.",
  });
}

    return res.status(200).json({
      success: true,
      message: "Authenticator 2FA enabled successfully.",
    });

  } catch (error) {
    console.error("VERIFY ADMIN TOTP SETUP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const setupAdminTOTP = async (req, res) => {
  try {
    const admin = await Admin.findById(req.admin._id)
      .select("+totpSecret +totpEnrollmentChallengeId");

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found.",
      });
    }

    if (admin.isTotpEnabled) {
      return res.status(400).json({
        success: false,
        message: "Authenticator is already enabled.",
      });
    }

if (admin.totpSecret) {
  const existingSecret = decryptTOTPSecret(admin.totpSecret);

  const qrCode = await regenerateTOTPQRCode(
    admin.email,
    existingSecret
  );

  res.set("Cache-Control", "no-store");

  return res.status(200).json({
    success: true,
    message: "Existing Authenticator QR code retrieved.",
    qrCode,
    manualEntryKey: existingSecret,
  });
}

    const { secret, qrCode } = await generateTOTPSetup(
      admin.email
    );

  const updatedAdmin = await Admin.findOneAndUpdate(
  {
    _id: admin._id,
    isTotpEnabled: false,
    totpSecret: null,
    totpEnrollmentChallengeId: admin.totpEnrollmentChallengeId,
  },
  {
    $set: {
  totpSecret: encryptTOTPSecret(secret),
  lastTotpLoginStep: -1,
},
  },
  { new: true }
);

if (!updatedAdmin) {
  return res.status(409).json({
    success: false,
    message: "Authenticator setup already started. Please verify or login again.",
  });
}

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Scan this QR code with your Authenticator app.",
      qrCode,
      manualEntryKey: secret,
    });

  } catch (error) {
    console.error("ADMIN TOTP SETUP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const generateAdminBackupCodes = () => {
  return Array.from({ length: 10 }, () =>
    crypto.randomBytes(16).toString("hex").toUpperCase()
  );
};
  
const setupAdminBackupCodes = async (req, res) => {
  try {
    const { token } = req.body;

    if (!/^\d{6}$/.test(String(token || ""))) {
      return res.status(400).json({
        success: false,
        message: "Valid 6-digit Authenticator OTP is required.",
      });
    }

    const admin = await Admin.findById(req.admin._id)
      .select("+totpSecret +backupCodes");

    if (
  !admin ||
  !admin.isVerified ||
  admin.isBlocked ||
  !admin.isTotpEnabled ||
  !admin.totpSecret
) {
      return res.status(400).json({
        success: false,
        message: "Please enable Authenticator 2FA first.",
      });
    }

    const secret = decryptTOTPSecret(admin.totpSecret);

    const verifiedStep = verifyTOTPWithStep(secret, token);

if (verifiedStep === null) {
  return res.status(400).json({
    success: false,
    message: "Invalid or already used Authenticator OTP.",
  });
}

    const backupCodes = generateAdminBackupCodes();

const hashedBackupCodes = backupCodes.map((code) =>
  crypto.createHash("sha256").update(code).digest("hex")
);

const updatedAdmin = await Admin.findOneAndUpdate(
 {
  _id: admin._id,
  isVerified: true,
  isBlocked: false,
  isTotpEnabled: true,
  totpSecret: admin.totpSecret,
  $or: [
    { lastTotpLoginStep: { $lt: verifiedStep } },
    { lastTotpLoginStep: { $exists: false } },
    { lastTotpLoginStep: null },
  ],
},
  {
    $set: {
      backupCodes: hashedBackupCodes,
      lastTotpLoginStep: verifiedStep,
    },
  },
  { new: true }
);

if (!updatedAdmin) {
  return res.status(409).json({
    success: false,
    message: "Authenticator code already used. Please try a new code.",
  });
}

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Backup codes generated successfully. Save them securely; they will be shown only once.",
      backupCodes,
    });

  } catch (error) {
    console.error("ADMIN BACKUP CODE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const verifyAdminTOTPLogin = async (req, res) => {
  try {

    res.set("Cache-Control", "no-store");
    const { challengeToken, token, backupCode } = req.body;

   if (
  !challengeToken ||
  (Boolean(token) === Boolean(backupCode))
) {
  return res.status(400).json({
    success: false,
    message: "Provide either Authenticator OTP or Backup Code.",
  });
}

    if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  return res.status(500).json({
    success: false,
    message: "Server configuration error.",
  });
}

let decoded;

try {
  decoded = jwt.verify(
    challengeToken,
    process.env.ADMIN_TOTP_CHALLENGE_SECRET,
    { algorithms: ["HS256"] }
  );
} catch (error) {
  return res.status(401).json({
    success: false,
    message: "Invalid or expired login challenge.",
  });
}
    

if (
  !decoded.id ||
  decoded.role !== "admin" ||
  decoded.purpose !== "admin-totp" ||
  typeof decoded.challengeId !== "string"
) {
      return res.status(401).json({
        success: false,
        message: "Invalid login challenge.",
      });
    }

    const admin = await Admin.findById(decoded.id)
      .select("+totpSecret +backupCodes +lastTotpLoginStep");

    if (!admin || !admin.isVerified || admin.isBlocked || !admin.isTotpEnabled) {
      return res.status(401).json({
        success: false,
        message: "Admin verification failed.",
      });
    }

   if (!process.env.JWT_SECRET || !process.env.JWT_REFRESH_SECRET) {
  throw new Error("JWT secrets are not configured.");
}

let consumedChallenge = null;

const challengeFilter = {
  _id: admin._id,
  totpChallengeId: decoded.challengeId,
  isVerified: true,
  isBlocked: false,
  isTotpEnabled: true,
};

if (typeof token === "string" && /^\d{6}$/.test(token)) {
  const secret = decryptTOTPSecret(admin.totpSecret);
  const acceptedStep = verifyTOTPWithStep(secret, token);

  if (acceptedStep !== null) {
    consumedChallenge = await Admin.findOneAndUpdate(
      {
        ...challengeFilter,
       $or: [
  { lastTotpLoginStep: { $lt: acceptedStep } },
  { lastTotpLoginStep: { $exists: false } },
  { lastTotpLoginStep: null },
],
      },
      {
        $set: {
          lastTotpLoginStep: acceptedStep,
          totpChallengeId: null,
          totpChallengeAttempts: 0,
        },
      },
      { new: true }
    );
  }
} else if (typeof backupCode === "string" && backupCode.trim()) {

  const hashedBackupCode = crypto
    .createHash("sha256")
    .update(backupCode.trim().toUpperCase())
    .digest("hex");

  consumedChallenge = await Admin.findOneAndUpdate(
    {
      ...challengeFilter,
      backupCodes: hashedBackupCode,
    },
    {
      $pull: { backupCodes: hashedBackupCode },
      $set: {
        totpChallengeId: null,
        totpChallengeAttempts: 0,
      },
    },
    { new: true }
  );
}

if (!consumedChallenge) {
  const failedAttempt = await Admin.updateOne(
    {
      ...challengeFilter,
      totpChallengeAttempts: { $lt: 2 },
    },
    {
      $inc: { totpChallengeAttempts: 1 },
    }
  );

  // Third failed attempt: invalidate the challenge.
  if (failedAttempt.modifiedCount !== 1) {
    await Admin.updateOne(
      {
        ...challengeFilter,
        totpChallengeAttempts: { $gte: 2 },
      },
      {
        $set: {
          totpChallengeId: null,
          totpChallengeAttempts: 0,
        },
      }
    );
  }

  return res.status(401).json({
    success: false,
    message: "Invalid verification. Please try again or login again.",
  });
}

    // Absolute 12-hour session expiry
const sessionExpiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);

const sessionPayload = {
  id: admin._id,
  role: "admin",
  tokenVersion: admin.tokenVersion,
  sessionExpiresAt: sessionExpiresAt.getTime(),
};

const accessToken = jwt.sign(
  sessionPayload,
  process.env.JWT_SECRET,
  { expiresIn: "5m", algorithm: "HS256" }
);

const refreshToken = jwt.sign(
  sessionPayload,
  process.env.JWT_REFRESH_SECRET,
  { expiresIn: "12h", algorithm: "HS256" }
);

const refreshTokenHash = crypto
  .createHash("sha256")
  .update(refreshToken)
  .digest("hex");

    const updatedAdmin = await Admin.findOneAndUpdate(
  {
    _id: admin._id,
    tokenVersion: admin.tokenVersion,
    totpChallengeId: null,
    isVerified: true,
    isBlocked: false,
    isTotpEnabled: true,
  },
  {
$set: {
  refreshToken: refreshTokenHash,
  sessionExpiresAt,
  lastLogin: new Date(),
},
  },
  { new: true }
);

if (!updatedAdmin) {
  return res.status(401).json({
    success: false,
    message: "Admin login verification failed. Please login again.",
  });
}

    return res.status(200).json({
      success: true,
      message: "Admin login successful.",
      accessToken,
      refreshToken,
      admin: {
        id: admin._id,
        firstName: admin.firstName,
        lastName: admin.lastName,
        email: admin.email,
        phone: admin.phone,
        avatar: admin.avatar,
        role: admin.role,
        isVerified: admin.isVerified,
        lastLogin: admin.lastLogin,
      },
    });

  } catch (error) {
    console.log("ADMIN TOTP LOGIN ERROR:", error);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired login challenge.",
    });
  }
};

   const loginAdmin = async (req, res) => {
  try {

    const { email, password } = req.body;

   
if (
  typeof email !== "string" ||
  typeof password !== "string" ||
  validateEmail(email) !== null ||
  !password
) {
  return res.status(400).json({
    success: false,
    message: "Email and password are required.",
  });
}


    const normalizedEmail = email.trim().toLowerCase();

    const admin = await Admin.findOne({
  email: normalizedEmail,
}).select("+password +totpSecret")

    if (!admin) {
      return res.status(401).json({ success: false, message: "Invalid email or password.", });}


    if (!admin.isVerified) {
      return res.status(401).json({ success: false, message: "Invalid email or password.",});}


    if (admin.isBlocked) {
      return res.status(401).json({ success: false, message: "Invalid email or password.", });}

      if (admin.loginLockedUntil && admin.loginLockedUntil > new Date()) {
  return res.status(401).json({
    success: false,
    message: "Invalid email or password.",
  });
}


    const passwordMatch = await bcrypt.compare( password, admin.password);

    if (!passwordMatch) {
  const now = new Date();
  const windowStart = new Date(now.getTime() - 30 * 60 * 1000);
  const lockUntil = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const newWindow = {
    $or: [
      {
        $eq: [
          { $ifNull: ["$loginFailureWindowStartedAt", null] },
          null,
        ],
      },
      {
        $lte: ["$loginFailureWindowStartedAt", windowStart],
      },
    ],
  };

  const nextAttempts = {
    $cond: [
      newWindow,
      1,
      { $add: [{ $ifNull: ["$loginFailedAttempts", 0] }, 1] },
    ],
  };

  const updatedAdmin = await Admin.findOneAndUpdate(
   {
  _id: admin._id,
  password: admin.password,
  isVerified: true,
  isBlocked: false,
  $or: [
    { loginLockedUntil: null },
    { loginLockedUntil: { $lte: now } },
  ],
},
    [
      {
        $set: {
          loginFailedAttempts: nextAttempts,
          loginFailureWindowStartedAt: {
            $cond: [
              newWindow,
              now,
              "$loginFailureWindowStartedAt",
            ],
          },
          loginLockedUntil: {
            $cond: [
              { $gte: [nextAttempts, 5] },
              lockUntil,
              "$loginLockedUntil",
            ],
          },
        },
      },
    ],
    { new: true }
  );

  if (
  updatedAdmin &&
  updatedAdmin.loginFailedAttempts >= 5 &&
  updatedAdmin.loginLockedUntil
) {
  try {
    await createEmailJob({
  jobId: `admin-lockout-${updatedAdmin._id}-${updatedAdmin.loginLockedUntil.getTime()}`,
  type: "adminLoginLockoutAlert",
  recipient: updatedAdmin.email,
  payload: {
    email: updatedAdmin.email,
    lockUntil: updatedAdmin.loginLockedUntil,
  },
  jobExpiresAt: updatedAdmin.loginLockedUntil,
  maxAttempts: 5,
});
  } catch (emailError) {
    console.error(
      "ADMIN LOCKOUT ALERT JOB ERROR:",
      emailError.message
    );
  }
}

  return res.status(401).json({
    success: false,
    message: "Invalid email or password.",
  });
}

const loginReset = await Admin.updateOne(
  {
    _id: admin._id,
    password: admin.password,
    isVerified: true,
    isBlocked: false,
    $or: [
      { loginLockedUntil: null },
      { loginLockedUntil: { $lte: new Date() } },
    ],
  },
  {
    $set: {
      loginFailedAttempts: 0,
      loginFailureWindowStartedAt: null,
      loginLockedUntil: null,
    },
  }
);

if (loginReset.matchedCount !== 1) {
  return res.status(401).json({
    success: false,
    message: "Invalid email or password.",
  });
}


if (!admin.isTotpEnabled || !admin.totpSecret) {
  if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
    throw new Error("TOTP challenge secret is not configured.");
  }

  const enrollmentChallengeId = crypto.randomUUID();

const challengeSaved = await Admin.updateOne(
  {
    _id: admin._id,
    isVerified: true,
    isBlocked: false,
    isTotpEnabled: false,
    password: admin.password,
  },
  {
    $set: {
      totpEnrollmentChallengeId: enrollmentChallengeId,
      totpSetupAttempts: 0,
    },
  }
);

if (challengeSaved.modifiedCount !== 1) {
  return res.status(401).json({
    success: false,
    message: "Unable to create TOTP enrollment challenge.",
  });
}

const enrollmentToken = jwt.sign(
  {
    id: admin._id,
    role: "admin",
    purpose: "admin-totp-enrollment",
    challengeId: enrollmentChallengeId,
  },
  process.env.ADMIN_TOTP_CHALLENGE_SECRET,
 { expiresIn: "10m", algorithm: "HS256" }
);

res.set("Cache-Control", "no-store");

  return res.status(200).json({
    success: true,
    message: "Password verified. Authenticator setup is required.",
    requiresTOTPSetup: true,
    enrollmentToken,
  });
}

if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  throw new Error("TOTP challenge secret is not configured.");
}


const challengeId = crypto.randomUUID();

// Save unique challenge ID in database
const challengeSaved = await Admin.updateOne(
  { _id: admin._id, isVerified: true, isBlocked: false, isTotpEnabled: true ,password: admin.password,},
  {
    $set: {
      totpChallengeId: challengeId,
      totpChallengeAttempts: 0,
    },
  }
);

if (challengeSaved.modifiedCount !== 1) {
  return res.status(401).json({
    success: false,
    message: "Unable to create login challenge.",
  });
}

const challengeToken = jwt.sign(
  {
    id: admin._id,
    role: "admin",
    purpose: "admin-totp",
    challengeId,
  },
  process.env.ADMIN_TOTP_CHALLENGE_SECRET,
 { expiresIn: "10m", algorithm: "HS256" }
);

res.set("Cache-Control", "no-store");
return res.status(200).json({
  success: true,
  message: "Password verified. Authenticator OTP is required.",
  requiresTOTP: true,
  challengeToken,
});

  } catch (error) {

    console.log("ADMIN LOGIN ERROR:", error);

    return res.status(500).json({ success: false, message: "Server Error.",});}};
      
const getAdminProfile = async (req, res) => {
  try {
    const admin = {
      id: req.admin._id,
      firstName: req.admin.firstName,
      lastName: req.admin.lastName,
      email: req.admin.email,
      phone: req.admin.phone,
      avatar: req.admin.avatar,
      role: req.admin.role,
      isVerified: req.admin.isVerified,
      lastLogin: req.admin.lastLogin,
      createdAt: req.admin.createdAt,
    };

    return res.status(200).json({
      success: true,
      admin,
    });
  } catch (error) {
    console.log("GET ADMIN PROFILE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const getCurrentAdmin = async (req, res) => {
  try {
    const admin = {
      id: req.admin._id,
      firstName: req.admin.firstName,
      lastName: req.admin.lastName,
      email: req.admin.email,
      phone: req.admin.phone,
      avatar: req.admin.avatar,
      role: req.admin.role,
      isVerified: req.admin.isVerified,
      lastLogin: req.admin.lastLogin,
      createdAt: req.admin.createdAt,
    };

    return res.status(200).json({
      success: true,
      message: "Admin profile fetched successfully.",
      admin,
    });
  } catch (error) {
    console.log("GET CURRENT ADMIN ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};


const logoutAdmin = async (req, res) => {
  try {
    const adminId = req.admin._id;

    const admin = await Admin.findOneAndUpdate(
      { _id: adminId },
      {
        $set: {
          refreshToken: "",
          sessionExpiresAt: null,
        },
        $inc: {
          tokenVersion: 1,
        },
      },
      { new: true }
    );

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found.",
      });
    }

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Admin logged out successfully.",
    });

  } catch (error) {
    console.error("ADMIN LOGOUT ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};
  
const refreshAdminToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (
      typeof refreshToken !== "string" ||
      !refreshToken.trim()
    ) {
      return res.status(401).json({
        success: false,
        message: "Refresh token is required.",
      });
    }

    if (
      !process.env.JWT_REFRESH_SECRET ||
      !process.env.JWT_SECRET
    ) {
      throw new Error("JWT secrets are not configured.");
    }

   const decoded = jwt.verify(
  refreshToken,
  process.env.JWT_REFRESH_SECRET,
  { algorithms: ["HS256"] }
);

const refreshTokenHash = crypto
  .createHash("sha256")
  .update(refreshToken)
  .digest("hex");

   if (
  !decoded.id ||
  decoded.role !== "admin" ||
  !Number.isInteger(decoded.tokenVersion) ||
  !Number.isInteger(decoded.exp) ||
  decoded.exp <= Math.floor(Date.now() / 1000) ||
  !Number.isInteger(decoded.sessionExpiresAt)
){
      return res.status(401).json({
        success: false,
        message: "Invalid refresh token.",
      });
    }

   const admin = await Admin.findOne({
  _id: decoded.id,
  refreshToken: refreshTokenHash,
  isVerified: true,
  isBlocked: false,
  isTotpEnabled: true,
});

    if (
      !admin ||
      decoded.tokenVersion !== admin.tokenVersion
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid refresh token.",
      });
    }

      // Validate absolute session expiry
if (
  !admin.sessionExpiresAt ||
  admin.sessionExpiresAt.getTime() <= Date.now() ||
  decoded.sessionExpiresAt !== admin.sessionExpiresAt.getTime()
) {
  return res.status(401).json({
    success: false,
    message: "Admin session expired. Please login again.",
  });
}

const remainingSeconds = Math.floor(
  (admin.sessionExpiresAt.getTime() - Date.now()) / 1000
);

 if (remainingSeconds <= 0) {
  return res.status(401).json({
    success: false,
    message: "Admin session expired. Please login again.",
  });
}


    const sessionPayload = {
  id: admin._id,
  role: "admin",
  tokenVersion: admin.tokenVersion,
  sessionExpiresAt: admin.sessionExpiresAt.getTime(),
};

const accessToken = jwt.sign(
  sessionPayload,
  process.env.JWT_SECRET,
  {
    expiresIn: Math.min(15 * 60, remainingSeconds),
    algorithm: "HS256",
  }
);

const newRefreshToken = jwt.sign(
  sessionPayload,
  process.env.JWT_REFRESH_SECRET,
  {
    expiresIn: remainingSeconds,algorithm: "HS256",
  }
);

const newRefreshTokenHash = crypto
  .createHash("sha256")
  .update(newRefreshToken)
  .digest("hex");

    // Atomic refresh token rotation
    const updatedAdmin = await Admin.findOneAndUpdate(
      {
        _id: admin._id,
        refreshToken: refreshTokenHash,
        tokenVersion: admin.tokenVersion,
        isVerified: true,
        isBlocked: false,
        sessionExpiresAt: admin.sessionExpiresAt,
        isTotpEnabled: true,
      },
      {
        $set: {
        refreshToken: newRefreshTokenHash,
        },
      },
      { new: true }
    );

    if (!updatedAdmin) {
      return res.status(401).json({
        success: false,
        message: "Refresh token already used or invalid.",
      });
    }

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Token refreshed successfully.",
      accessToken,
      refreshToken: newRefreshToken,
    });

  } catch (error) {
    if (
      error.name !== "TokenExpiredError" &&
      error.name !== "JsonWebTokenError"
    ) {
      console.log("ADMIN REFRESH TOKEN ERROR:", error);
    }

    return res.status(401).json({
      success: false,
      message: "Invalid or expired refresh token.",
    });
  }
};



const forgotAdminPassword = async (req, res) => {
  try {
    const { email, token } = req.body;

    if (
      typeof email !== "string" ||
      validateEmail(email) !== null ||
      typeof token !== "string" ||
      !/^\d{6}$/.test(token.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid email and 6-digit Authenticator code are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedToken = token.trim();
    const now = new Date();

    const admin = await Admin.findOne({
      email: normalizedEmail,
    }).select(
      "+totpSecret +lastTotpLoginStep +resetTransactionId"
    );

    if (!admin || !admin.isVerified || admin.isBlocked) {
      return res.status(200).json({
        success: true,
        message: "If the account is eligible, password reset instructions will be sent.",
      });
    }

    if (!admin.isTotpEnabled || !admin.totpSecret) {
      return res.status(403).json({
        success: false,
        message: "Authenticator 2FA is not enabled.",
      });
    }

    // Prevent creating another transaction during active reset.
    if (
      admin.otpPurpose === "forgotPasswordVerified" &&
      admin.resetTokenExpiresAt &&
      admin.resetTokenExpiresAt > now
    ) {
      return res.status(200).json({
        success: true,
        message: "If the account is eligible, password reset instructions will be sent.",
      });
    }

    // Check resend cooldown before consuming TOTP.
    if (
      admin.otpResendAvailableAt &&
      now < admin.otpResendAvailableAt
    ) {
      return res.status(200).json({
        success: true,
        message: "If the account is eligible, password reset instructions will be sent.",
      });
    }

    // Generate a new transaction.
    const rawTransactionId = crypto.randomBytes(32).toString("hex");
    const transactionIdHash = hashOTP(rawTransactionId);
    const transactionExpiresAt = new Date(
      now.getTime() + 10 * 60 * 1000
    );

    // Start transaction. This also replaces any previous pending transaction.
    const initiatedAdmin = await Admin.findOneAndUpdate(
      {
        _id: admin._id,
        isVerified: true,
        isBlocked: false,
        isTotpEnabled: true,
        totpSecret: admin.totpSecret,
      },
      {
        $set: {
          resetTransactionId: transactionIdHash,
          resetTransactionStatus: "INITIATED",
          resetTransactionExpiresAt: transactionExpiresAt,
          resetTransactionAttempts: 0,

          otp: null,
          otpExpiresAt: null,
          otpPurpose: null,
          otpAttempts: 0,

          resetToken: null,
          resetTokenExpiresAt: null,
        },
      },
      { new: true }
    );

    if (!initiatedAdmin) {
      return res.status(409).json({
        success: false,
        message: "Unable to initiate password reset. Please try again.",
      });
    }

    // Verify first TOTP.
    const secret = decryptTOTPSecret(admin.totpSecret);
    const acceptedStep = verifyTOTPWithStep(
      secret,
      normalizedToken
    );

    if (acceptedStep === null) {
      const failed = await Admin.findOneAndUpdate(
        {
          _id: admin._id,
          resetTransactionId: transactionIdHash,
          resetTransactionStatus: "INITIATED",
          resetTransactionExpiresAt: { $gt: new Date() },
          resetTransactionAttempts: { $lt: 3 },
        },
        {
          $inc: { resetTransactionAttempts: 1 },
        },
        { new: true }
      );

      if (failed && failed.resetTransactionAttempts >= 3) {
        await Admin.updateOne(
          {
            _id: admin._id,
            resetTransactionId: transactionIdHash,
            resetTransactionStatus: "INITIATED",
          },
          {
            $set: {
              resetTransactionStatus: "INVALIDATED",
            },
          }
        );

        return res.status(429).json({
          success: false,
          message: "Maximum Authenticator attempts reached. Please start again.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Invalid Authenticator code.",
      });
    }

    // Atomically prevent TOTP replay and advance transaction.
    const totpUpdated = await Admin.findOneAndUpdate(
      {
        _id: admin._id,
        isVerified: true,
        isBlocked: false,
        isTotpEnabled: true,
        totpSecret: admin.totpSecret,

        resetTransactionId: transactionIdHash,
        resetTransactionStatus: "INITIATED",
        resetTransactionExpiresAt: { $gt: new Date() },

        $or: [
          { lastTotpLoginStep: { $lt: acceptedStep } },
          { lastTotpLoginStep: { $exists: false } },
          { lastTotpLoginStep: null },
        ],
      },
      {
        $set: {
          lastTotpLoginStep: acceptedStep,
          resetTransactionStatus: "FIRST_TOTP_VERIFIED",
        },
      },
      { new: true }
    );

    if (!totpUpdated) {
      await Admin.updateOne(
        {
          _id: admin._id,
          resetTransactionId: transactionIdHash,
          resetTransactionStatus: "INITIATED",
        },
        {
          $set: {
            resetTransactionStatus: "INVALIDATED",
          },
        }
      );

      return res.status(409).json({
        success: false,
        message: "Authenticator code already used or transaction expired. Please try again.",
      });
    }

    // Generate email OTP.
    const otp = generateOTP();
    const otpExpiresAt = new Date(Date.now() + 2 * 60 * 1000);

    const updatedAdmin = await Admin.findOneAndUpdate(
      {
        _id: admin._id,
        isVerified: true,
        isBlocked: false,

        resetTransactionId: transactionIdHash,
        resetTransactionStatus: "FIRST_TOTP_VERIFIED",
        resetTransactionExpiresAt: { $gt: new Date() },
      },
      {
        $set: {
          otp: hashOTP(otp),
          otpExpiresAt,
          otpPurpose: "forgotPassword",
          otpAttempts: 0,
          otpResendAvailableAt: new Date(Date.now() + 60 * 1000),
          resetTransactionStatus: "EMAIL_OTP_SENT",
        },
      },
      { new: true }
    );

    if (!updatedAdmin) {
      await Admin.updateOne(
        {
          _id: admin._id,
          resetTransactionId: transactionIdHash,
        },
        {
          $set: {
            resetTransactionStatus: "INVALIDATED",
          },
        }
      );

      return res.status(409).json({
        success: false,
        message: "Password reset transaction expired. Please start again.",
      });
    }

    // Queue email.
    try {
      await createEmailJob({
        jobId: crypto.randomUUID(),
        type: "sendAdminForgotPasswordOTP",
        recipient: normalizedEmail,
        payload: {
          email: normalizedEmail,
          otp,
        },
        jobExpiresAt: otpExpiresAt,
        maxAttempts: 5,
      });
    } catch (emailError) {
      await Admin.updateOne(
        {
          _id: admin._id,
          resetTransactionId: transactionIdHash,
          resetTransactionStatus: "EMAIL_OTP_SENT",
          otp: hashOTP(otp),
        },
        {
          $set: {
            otp: null,
            otpExpiresAt: null,
            otpPurpose: null,
            otpAttempts: 0,
            otpResendAvailableAt: null,
            resetTransactionStatus: "INVALIDATED",
          },
        }
      );

      throw emailError;
    }

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "If the account is eligible, password reset instructions will be sent.",
      resetTransactionId: rawTransactionId,
      expiresAt: transactionExpiresAt,
    });

  } catch (error) {
    console.log("FORGOT ADMIN PASSWORD ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};



const verifyForgotPasswordOTP = async (req, res) => {
  try {
    const { email, otp, resetTransactionId } = req.body;

    if (
      typeof email !== "string" ||
      validateEmail(email) !== null ||
      typeof otp !== "string" ||
      !/^\d{6}$/.test(otp.trim()) ||
      typeof resetTransactionId !== "string" ||
      resetTransactionId.length !== 64
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid email, email OTP and reset transaction ID are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedOTP = otp.trim();
    const transactionIdHash = hashOTP(resetTransactionId);
    const now = new Date();

    const admin = await Admin.findOne({
      email: normalizedEmail,
    }).select(
      "+otp +resetTransactionId"
    );

    if (!admin || !admin.isVerified || admin.isBlocked) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired password reset transaction.",
      });
    }

    // Verify transaction and its current stage.
    if (
      !admin.resetTransactionId ||
      admin.resetTransactionId !== transactionIdHash ||
      admin.resetTransactionStatus !== "EMAIL_OTP_SENT" ||
      !admin.resetTransactionExpiresAt ||
      admin.resetTransactionExpiresAt <= now
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired password reset transaction.",
      });
    }

    if (
      admin.otpPurpose !== "forgotPassword" ||
      !admin.otp ||
      !admin.otpExpiresAt
    ) {
      return res.status(400).json({
        success: false,
        message: "OTP not found. Please start password reset again.",
      });
    }

    if (admin.otpExpiresAt <= now) {
      await Admin.updateOne(
        {
          _id: admin._id,
          resetTransactionId: transactionIdHash,
          resetTransactionStatus: "EMAIL_OTP_SENT",
          otpPurpose: "forgotPassword",
          otpExpiresAt: { $lte: now },
        },
        {
          $set: {
            otp: null,
            otpExpiresAt: null,
            otpPurpose: null,
            otpAttempts: 0,
            resetTransactionStatus: "EXPIRED",
          },
        }
      );

      return res.status(400).json({
        success: false,
        message: "Email OTP has expired. Please start again.",
      });
    }

    if ((admin.otpAttempts || 0) >= 3) {
      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts reached. Please start again.",
      });
    }

    // Verify email OTP.
    if (hashOTP(normalizedOTP) !== admin.otp) {
      const failedAttempt = await Admin.findOneAndUpdate(
        {
          _id: admin._id,
          resetTransactionId: transactionIdHash,
          resetTransactionStatus: "EMAIL_OTP_SENT",
          resetTransactionExpiresAt: { $gt: now },
          otp: admin.otp,
          otpPurpose: "forgotPassword",
          otpExpiresAt: { $gt: now },
          otpAttempts: { $lt: 3 },
        },
        {
          $inc: { otpAttempts: 1 },
        },
        { new: true }
      );

      if (!failedAttempt) {
        return res.status(409).json({
          success: false,
          message: "OTP or transaction is no longer valid. Please start again.",
        });
      }

      if (failedAttempt.otpAttempts >= 3) {
        await Admin.updateOne(
          {
            _id: admin._id,
            resetTransactionId: transactionIdHash,
            resetTransactionStatus: "EMAIL_OTP_SENT",
            otp: admin.otp,
            otpAttempts: { $gte: 3 },
          },
          {
            $set: {
              otp: null,
              otpExpiresAt: null,
              otpPurpose: null,
              otpAttempts: 0,
              resetTransactionStatus: "INVALIDATED",
            },
          }
        );

        return res.status(429).json({
          success: false,
          message: "Maximum OTP attempts reached. Please start again.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Invalid email OTP. Please try again.",
      });
    }

    // Atomically verify OTP and advance transaction.
    const verifiedAdmin = await Admin.findOneAndUpdate(
      {
        _id: admin._id,
        isVerified: true,
        isBlocked: false,

        resetTransactionId: transactionIdHash,
        resetTransactionStatus: "EMAIL_OTP_SENT",
        resetTransactionExpiresAt: { $gt: now },

        otp: hashOTP(normalizedOTP),
        otpPurpose: "forgotPassword",
        otpExpiresAt: { $gt: now },
        otpAttempts: { $lt: 3 },
      },
      {
        $set: {
          otp: null,
          otpExpiresAt: null,
          otpPurpose: "forgotPasswordVerified",
          otpAttempts: 0,
          otpResendAvailableAt: null,
          resetTransactionStatus: "EMAIL_OTP_VERIFIED",
        },
      },
      { new: true }
    );

    if (!verifiedAdmin) {
      return res.status(409).json({
        success: false,
        message: "OTP or transaction is no longer valid. Please start again.",
      });
    }

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Email OTP verified successfully. Please verify your Authenticator code.",
    });

  } catch (error) {
    console.log("VERIFY FORGOT PASSWORD OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};




const resetAdminPassword = async (req, res) => {
  try {

   const { email, resetToken, newPassword, confirmPassword } = req.body;


    if (
  typeof email !== "string" ||
   validateEmail(email) !== null ||
  typeof resetToken !== "string" ||
  !/^[a-f0-9]{64}$/.test(resetToken) ||
  typeof newPassword !== "string" ||
  typeof confirmPassword !== "string" ||
  !newPassword ||
  !confirmPassword
) {
  return res.status(400).json({
    success: false,
    message: "Valid email, reset token and passwords are required.",
  });
}


    if (newPassword !== confirmPassword) {
      return res.status(400).json({ success: false, message: "Passwords do not match.", });}


    const passwordError = validatePassword(newPassword);

    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError, });}

    const normalizedEmail = email.trim().toLowerCase();

    const admin = await Admin.findOne({
  email: normalizedEmail,
}).select("+resetToken +resetTokenExpiresAt");


    if (!admin || !admin.isVerified || admin.isBlocked) {
  return res.status(400).json({
    success: false,
    message: "Invalid or expired password reset session.",
  });
}

     const resetTokenHash = hashOTP(resetToken);

if (
  admin.otpPurpose !== "forgotPasswordVerified" ||
  !admin.resetToken ||
  admin.resetToken !== resetTokenHash ||
  !admin.resetTokenExpiresAt ||
  admin.resetTokenExpiresAt <= new Date()
) {
  return res.status(400).json({
    success: false,
    message: "Invalid or expired password reset session.",
  });
}

     const hashedPassword = await bcrypt.hash(newPassword, 10);
const now = new Date();

const updatedAdmin = await Admin.findOneAndUpdate(
  {
    _id: admin._id,
    resetToken: resetTokenHash,
    resetTokenExpiresAt: { $gt: now },
    otpPurpose: "forgotPasswordVerified",
    isVerified: true,
    isBlocked: false,
  },
  {
    $set: {
      password: hashedPassword,
      refreshToken: "",
      sessionExpiresAt: null,
      resetToken: null,
      resetTokenExpiresAt: null,
      otp: null,
      otpExpiresAt: null,
      otpPurpose: null,
      otpResendAvailableAt: null,
      otpAttempts: 0,
    },
    $inc: { tokenVersion: 1 },
  },
  { new: true }
);

if (!updatedAdmin) {
  return res.status(400).json({
    success: false,
    message: "Invalid or expired password reset session.",
  });
}

res.set("Cache-Control", "no-store");

    return res.status(200).json({ success: true, message: "Password reset successfully. Please login again.", });

  } catch (error) {

    return res.status(500).json({ success: false, message: "Server Error",});}};


   const resendForgotPasswordOTP = async (req, res) => {
  try {
    const { email } = req.body;

if (typeof email !== "string" || validateEmail(email) !== null) {
  return res.status(400).json({
    success: false,
    message: "Please provide a valid email address.",
  });
}

const normalizedEmail = email.trim().toLowerCase();

const admin = await Admin.findOne({
  email: normalizedEmail,
}).select("+otp +resetToken +resetTokenExpiresAt");

    if (!admin || !admin.isVerified || admin.isBlocked) {
  return res.status(200).json({
    success: true,
    message: "If the account is eligible, a password reset OTP will be sent.",
  });
}
    if (
  admin.otpPurpose === "forgotPasswordVerified" &&
  admin.resetTokenExpiresAt &&
  admin.resetTokenExpiresAt > new Date()
) {
  return res.status(200).json({
  success: true,
  message: "If the account is eligible, a password reset OTP will be sent.",
});
}

   const now = new Date();
   const previousOTP = {
  otp: admin.otp,
  otpExpiresAt: admin.otpExpiresAt,
  otpPurpose: admin.otpPurpose,
  otpAttempts: admin.otpAttempts,
  otpResendAvailableAt: admin.otpResendAvailableAt,
  resetToken: admin.resetToken,
  resetTokenExpiresAt: admin.resetTokenExpiresAt,
};

const otp = generateOTP();
const otpExpiresAt = new Date(now.getTime() + 2 * 60 * 1000);

const updatedAdmin = await Admin.findOneAndUpdate(
  {
    _id: admin._id,
    isVerified: true,
    isBlocked: false,
     $and: [
  {
    $or: [
      { otpPurpose: { $in: [null, "forgotPassword"] } },
      {
        otpPurpose: "forgotPasswordVerified",
        resetTokenExpiresAt: { $lte: now },
      },
      {
        otpPurpose: "forgotPasswordVerified",
        resetTokenExpiresAt: null,
      },
    ],
  },
  {
    $or: [
      { otpResendAvailableAt: null },
      { otpResendAvailableAt: { $lte: now } },
    ],
  },
],
  },
  {
    $set: {
      otp: hashOTP(otp),
      otpExpiresAt,
      otpPurpose: "forgotPassword",
      otpAttempts: 0,
      otpResendAvailableAt: new Date(now.getTime() + 60 * 1000),
      resetToken: null,
      resetTokenExpiresAt: null,
    },
  },
  { new: true }
);

if (!updatedAdmin) {
  return res.status(200).json({
  success: true,
  message: "If the account is eligible, a password reset OTP will be sent.",
});
}
    

    try {
      await createEmailJob({
        jobId: crypto.randomUUID(),
        type: "sendAdminForgotPasswordOTP",
        recipient: normalizedEmail,
        payload: {
          email: normalizedEmail,
          otp,
        },
        jobExpiresAt: otpExpiresAt,
        maxAttempts: 5,
      });
    } catch (emailError) {
      await Admin.updateOne(
  {
    _id: updatedAdmin._id,
    otp: hashOTP(otp),
    otpPurpose: "forgotPassword",
    otpExpiresAt,
  },
 {
  $set: previousOTP,
}
);
      throw emailError;
    }

    return res.status(200).json({
  success: true,
  message: "If the account is eligible, a password reset OTP will be sent.",
});

  } catch (error) {
    console.log("RESEND FORGOT ADMIN OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};
    

const changeAdminPassword = async (req, res) => {
  try {

   const adminId = req.admin._id;

    const { currentPassword,  newPassword, confirmPassword, } = req.body;

   
  if (
  typeof currentPassword !== "string" ||
  typeof newPassword !== "string" ||
  typeof confirmPassword !== "string" ||
  !currentPassword ||
  !newPassword ||
  !confirmPassword
) {
  return res.status(400).json({
    success: false,
    message: "Current password, new password and confirm password are required.",
  });
}
    

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ success: false,  message: "New password and confirm password do not match.",});}


    const passwordError = validatePassword(newPassword);

    if (passwordError) {
      return res.status(400).json({ success: false, message: passwordError, }); }



    const admin = await Admin.findById(adminId).select("+password");

    if (!admin) {
      return res.status(404).json({ success: false, message: "Admin not found.",}); }


    if (admin.isBlocked) {
      return res.status(403).json({ success: false, message: "Admin account has been blocked.", });}


    const passwordMatch = await bcrypt.compare( currentPassword, admin.password);

    if (!passwordMatch) {
       return res.status(401).json({ success: false, message: "Current password is incorrect.", }); }

    const samePassword = await bcrypt.compare( newPassword, admin.password);

    if (samePassword) {
      return res.status(400).json({ success: false, message: "New password must be different from current password.", });}

    const hashedPassword = await bcrypt.hash( newPassword, 10 );

   
      const updatedAdmin = await Admin.findOneAndUpdate(
  {
    _id: adminId,
    password: admin.password,
    isBlocked: false,
  },
  {
    $set: {
      password: hashedPassword,
      refreshToken: "",
      sessionExpiresAt: null,
    },
    $inc: {
      tokenVersion: 1,
    },
  },
  { new: true }
);

if (!updatedAdmin) {
  return res.status(409).json({
    success: false,
    message: "Password or account status changed. Please login again.",
  });
}
  

    return res.status(200).json({ success: true, message: "Password changed successfully. Please login again.",});

  } catch (error) {

    return res.status(500).json({ success: false, message: "Server Error.",});}};


const verifyFirstAdminOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;

    console.log("OTP REQUEST DEBUG:", {
  body: req.body,
  emailType: typeof req.body?.email,
  otpType: typeof req.body?.otp,
  emailValid: validateEmail(req.body?.email),
  otpValid: /^\d{6}$/.test(String(req.body?.otp ?? "").trim()),
});

   if (
    
  typeof email !== "string" ||
  typeof otp !== "string" ||
  validateEmail(email) !== null ||
  !/^\d{6}$/.test(otp.trim())
) {
      return res.status(400).json({
        success: false,
        message: "Valid email and OTP are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedOTP = otp.trim();

    const pendingAdmin = await PendingAdminRegistration.findOne({
      email: normalizedEmail,
      registrationType: "firstAdmin",
      expiresAt: { $gt: new Date() },
      otpExpiresAt: { $gt: new Date() },
    });

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "First Admin signup not found or OTP expired.",
      });
    }

    // Verify First Admin registration reservation
const setupReservation = await AdminSetup.findOne({
  setupName: "first-admin",
  isCompleted: false,
  pendingRegistrationId: pendingAdmin._id,
});

if (!setupReservation) {
  return res.status(403).json({
    success: false,
    message: "First Admin registration reservation is invalid or expired.",
  });
}

    if ((pendingAdmin.otpAttempts || 0) >= 3) {
      await PendingAdminRegistration.deleteOne({
        _id: pendingAdmin._id,
      });

      await AdminSetup.updateOne(
  {
    setupName: "first-admin",
    isCompleted: false,
    pendingRegistrationId: pendingAdmin._id,
  },
  {
    $set: {
      pendingRegistrationId: null,
      setupStartedAt: null,
    },
  }
);
      

      return res.status(429).json({
        success: false,
        message: "Maximum OTP attempts reached. Please signup again.",
      });
    }

    
if (hashOTP(normalizedOTP) !== pendingAdmin.otpHash) {
  const failedAttempt = await PendingAdminRegistration.findOneAndUpdate(
    {
      _id: pendingAdmin._id,
      emailOtpVerifiedAt: null,
      otpHash: pendingAdmin.otpHash,
      otpExpiresAt: { $gt: new Date() },
      expiresAt: { $gt: new Date() },
      otpAttempts: { $lt: 3 },
    },
    {
      $inc: { otpAttempts: 1 },
    },
    { new: true }
  );

  if (!failedAttempt) {
    return res.status(409).json({
      success: false,
      message: "OTP expired, already used, or maximum attempts reached.",
    });
  }

  if (failedAttempt.otpAttempts >= 3) {
    await PendingAdminRegistration.deleteOne({
      _id: pendingAdmin._id,
      emailOtpVerifiedAt: null,
      otpAttempts: { $gte: 3 },
    });

    await AdminSetup.updateOne(
  {
    setupName: "first-admin",
    isCompleted: false,
    pendingRegistrationId: pendingAdmin._id,
  },
  {
    $set: {
      pendingRegistrationId: null,
      setupStartedAt: null,
    },
  }
);

    return res.status(429).json({
      success: false,
      message: "Maximum OTP attempts reached. Please signup again.",
    });
  }

  return res.status(400).json({
    success: false,
    message: "Invalid OTP.",
    remainingAttempts: 3 - failedAttempt.otpAttempts,
  });
}


    // Check permanent First Admin setup lock
    const existingSetup = await AdminSetup.findOne({
      setupName: "first-admin",
    });

    if (existingSetup?.isCompleted || await Admin.countDocuments() > 0) {
      return res.status(403).json({
        success: false,
        message: "First Admin setup is already completed.",
      });
    }

    // Check customer email and phone
    const existingCustomer = await Customer.findOne({
      $or: [
        { email: pendingAdmin.email },
        { phone: pendingAdmin.phone },
      ],
    });

   if (existingCustomer) {
  await PendingAdminRegistration.deleteOne({
    _id: pendingAdmin._id,
  });

  await AdminSetup.updateOne(
    {
      setupName: "first-admin",
      isCompleted: false,
      pendingRegistrationId: pendingAdmin._id,
    },
    {
      $set: {
        pendingRegistrationId: null,
        setupStartedAt: null,
      },
    }
  );

  return res.status(400).json({
    success: false,
    message: "Customer email or phone cannot be used for Admin.",
  });
}

    // Mark email OTP as verified
   
const verifiedAt = new Date();

const enrollmentChallengeId = crypto.randomUUID();

const verifiedPending = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    emailOtpVerifiedAt: null,
    otpHash: hashOTP(normalizedOTP),
    otpExpiresAt: { $gt: verifiedAt },
    expiresAt: { $gt: verifiedAt },
    otpAttempts: { $lt: 3 },
  },
  {
    $set: {
      emailOtpVerifiedAt: verifiedAt,
      otpHash: null,
      otpExpiresAt: null,
      totpEnrollmentChallengeId: enrollmentChallengeId,
    },
  },
  { new: true }
);

if (!verifiedPending) {
  return res.status(409).json({
    success: false,
    message: "OTP has already been used or expired. Please try again.",
  });
}

    // Temporary token for First Admin TOTP enrollment
    const enrollmentToken = jwt.sign(
      {
       id: verifiedPending._id,
        role: "admin",
        purpose: "first-admin-totp-enrollment",
          challengeId: enrollmentChallengeId,
      },
      process.env.ADMIN_TOTP_CHALLENGE_SECRET,
      { expiresIn: "10m", algorithm: "HS256" }
    );

    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Email verified. Please complete Authenticator setup.",
      requiresTOTPSetup: true,
      enrollmentToken,
    });

  } catch (error) {
    console.error("VERIFY FIRST ADMIN OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};


const setupFirstAdminTOTP = async (req, res) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Enrollment token is required.",
      });
    }

    const enrollmentToken = authHeader.split(" ")[1];

     if (!process.env.ADMIN_TOTP_CHALLENGE_SECRET) {
  return res.status(500).json({
    success: false,
    message: "Server configuration error.",
  });
}

let decoded;

try {
  decoded = jwt.verify(
    enrollmentToken,
    process.env.ADMIN_TOTP_CHALLENGE_SECRET,
    { algorithms: ["HS256"] }
  );
} catch (error) {
  return res.status(401).json({
    success: false,
    message: "Invalid or expired enrollment token.",
  });
}

    if (
  decoded.role !== "admin" ||
  decoded.purpose !== "first-admin-totp-enrollment" ||
  !decoded.id ||
  typeof decoded.challengeId !== "string"
) {
      return res.status(401).json({
        success: false,
        message: "Invalid enrollment token.",
      });
    }

    const pendingAdmin = await PendingAdminRegistration.findOne({
      _id: decoded.id,
      registrationType: "firstAdmin",
      emailOtpVerifiedAt: { $ne: null },
      totpEnrollmentChallengeId: decoded.challengeId,
      expiresAt: { $gt: new Date() },
    }).select("+totpSecretEncrypted");

    if (!pendingAdmin) {
      return res.status(404).json({
        success: false,
        message: "Pending First Admin registration not found or expired.",
      });
    }

    const setupReservation = await AdminSetup.findOne({
  setupName: "first-admin",
  isCompleted: false,
  pendingRegistrationId: pendingAdmin._id,
});

if (!setupReservation) {
  return res.status(403).json({
    success: false,
    message: "First Admin registration reservation is invalid or expired.",
  });
}

    if (pendingAdmin.totpVerifiedAt) {
      return res.status(400).json({
        success: false,
        message: "Authenticator has already been verified.",
      });
    }

    // Prevent replacing an existing pending TOTP secret
    if (pendingAdmin.totpSecretEncrypted) {
      return res.status(409).json({
        success: false,
        message: "TOTP setup has already started. Please complete verification.",
      });
    }

    const { secret, qrCode } = await generateTOTPSetup(
      pendingAdmin.email
    );

    
const encryptedSecret = encryptTOTPSecret(secret);

const secretSaved = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    registrationType: "firstAdmin",
    emailOtpVerifiedAt: { $ne: null },
    totpVerifiedAt: null,
    totpSecretEncrypted: null,
    totpEnrollmentChallengeId: decoded.challengeId,
    expiresAt: { $gt: new Date() },
  },
  {
    $set: {
      totpSecretEncrypted: encryptedSecret,
    },
  },
  { new: true }
);

if (!secretSaved) {
  return res.status(409).json({
    success: false,
    message: "Authenticator setup already started or registration expired. Please verify the existing setup.",
  });
}


    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      success: true,
      message: "Scan this QR code with Google Authenticator.",
      qrCode,
      manualEntryKey: secret,
    });

  } catch (error) {
    console.error("FIRST ADMIN TOTP SETUP ERROR:", error);

    return res.status(500).json({
  success: false,
  message: "Server Error.",
});
  }
};


const verifyFirstAdminTOTPSetup = async (req, res) => {
  try {
    const { token } = req.body;

    if (typeof token !== "string" || !/^\d{6}$/.test(token)) {
      return res.status(400).json({
        success: false,
        message: "Valid 6-digit Authenticator code is required.",
      });
    }

    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Enrollment token is required.",
      });
    }

    const decoded = jwt.verify(
  authHeader.split(" ")[1],
  process.env.ADMIN_TOTP_CHALLENGE_SECRET,
  { algorithms: ["HS256"] }
);

    if (
  decoded.role !== "admin" ||
  decoded.purpose !== "first-admin-totp-enrollment" ||
  !decoded.id ||
  typeof decoded.challengeId !== "string"
) {
      return res.status(401).json({
        success: false,
        message: "Invalid enrollment token.",
      });
    }

    const pendingAdmin = await PendingAdminRegistration.findOne({
      _id: decoded.id,
      registrationType: "firstAdmin",
      emailOtpVerifiedAt: { $ne: null },
      totpEnrollmentChallengeId: decoded.challengeId,
      expiresAt: { $gt: new Date() },
    }).select("+totpSecretEncrypted +totpAttempts");

    if (!pendingAdmin || !pendingAdmin.totpSecretEncrypted) {
      return res.status(404).json({
        success: false,
        message: "TOTP setup not found or expired.",
      });
    }

    const setupReservation = await AdminSetup.findOne({
  setupName: "first-admin",
  isCompleted: false,
  pendingRegistrationId: pendingAdmin._id,
});

if (!setupReservation) {
  return res.status(403).json({
    success: false,
    message: "First Admin registration reservation is invalid or expired.",
  });
}

    if (pendingAdmin.totpVerifiedAt) {
      return res.status(400).json({
        success: false,
        message: "Authenticator is already verified.",
      });
    }

    const secret = decryptTOTPSecret(
      pendingAdmin.totpSecretEncrypted
    );

       
const verifiedStep = verifyTOTPWithStep(secret, token);

if (verifiedStep === null) {
  const failedAttempt = await PendingAdminRegistration.findOneAndUpdate(
    {
      _id: pendingAdmin._id,
      emailOtpVerifiedAt: { $ne: null },
      totpVerifiedAt: null,
      totpSecretEncrypted: pendingAdmin.totpSecretEncrypted,
      totpEnrollmentChallengeId: decoded.challengeId,
      expiresAt: { $gt: new Date() },
      totpAttempts: { $lt: 3 },
    },
    {
      $inc: { totpAttempts: 1 },
    },
    { new: true }
  ).select("+totpAttempts");

  if (!failedAttempt) {
    return res.status(409).json({
      success: false,
      message: "TOTP setup expired, already verified, or attempts exceeded.",
    });
  }

  if (failedAttempt.totpAttempts >= 3) {
    await PendingAdminRegistration.updateOne(
      {
        _id: pendingAdmin._id,
        totpVerifiedAt: null,
        totpAttempts: { $gte: 3 },
      },
      {
        $set: {
          totpSecretEncrypted: null,
          totpAttempts: 0,
        },
      }
    );

    return res.status(400).json({
      success: false,
      message: "3 attempts exceeded. Please generate a new Authenticator QR code.",
    });
  }

  return res.status(400).json({
    success: false,
    message: "Invalid Authenticator code.",
    remainingAttempts: 3 - failedAttempt.totpAttempts,
  });
}


    // Recheck First Admin eligibility
    const existingSetup = await AdminSetup.findOne({
      setupName: "first-admin",
    });

    if (existingSetup?.isCompleted || await Admin.countDocuments() > 0) {
      return res.status(403).json({
        success: false,
        message: "First Admin setup is already completed.",
      });
    }

    const existingCustomer = await Customer.findOne({
      $or: [
        { email: pendingAdmin.email },
        { phone: pendingAdmin.phone },
      ],
    });

    if (existingCustomer) {
      return res.status(400).json({
        success: false,
        message: "Customer email or phone cannot be used for Admin.",
      });
    }

    const verifiedAt = new Date();

const totpClaim = await PendingAdminRegistration.findOneAndUpdate(
  {
    _id: pendingAdmin._id,
    emailOtpVerifiedAt: { $ne: null },
    totpVerifiedAt: null,
    totpSecretEncrypted: pendingAdmin.totpSecretEncrypted,
    expiresAt: { $gt: verifiedAt },
    totpAttempts: { $lt: 3 },
    totpEnrollmentChallengeId: decoded.challengeId,
  $or: [
  { lastTotpStep: { $lt: verifiedStep } },
  { lastTotpStep: { $exists: false } },
  { lastTotpStep: null },
],
  },
  {
   $set: {
  totpVerifiedAt: verifiedAt,
  totpAttempts: 0,
  lastTotpStep: verifiedStep,
},
  },
  { new: true }
);

if (!totpClaim) {
  return res.status(409).json({
    success: false,
    message: "Authenticator code already used or registration expired. Please try again.",
  });
}

    // Lock setup only after both verifications
    let setupLock;

    try {
      setupLock = await AdminSetup.findOneAndUpdate(
       {
  setupName: "first-admin",
  isCompleted: { $ne: true },
  pendingRegistrationId: pendingAdmin._id,
},
        {
         $set: {
  isCompleted: true,
  setupStartedAt: new Date(),
},
        },
        {
          new: true,
        }
      );
    } catch (error) {
      if (error.code === 11000) {
        return res.status(403).json({
          success: false,
          message: "First Admin setup is already locked.",
        });
      }
      throw error;
    }

    if (!setupLock) {
  await PendingAdminRegistration.updateOne(
    {
      _id: pendingAdmin._id,
      totpVerifiedAt: { $ne: null },
    },
    {
      $set: {
        totpVerifiedAt: null,
        totpAttempts: 0,
      },
    }
  );

  return res.status(403).json({
    success: false,
    message: "First Admin setup is already completed.",
  });
}

    let admin;

    try {
      const now = new Date();

      admin = await Admin.create({
        firstName: pendingAdmin.firstName,
        lastName: pendingAdmin.lastName,
        email: pendingAdmin.email,
        phone: pendingAdmin.phone,
        password: pendingAdmin.password,
        avatar: pendingAdmin.avatar,
        role: "admin",
        isVerified: true,
        totpSecret: pendingAdmin.totpSecretEncrypted,
        isTotpEnabled: true,
        totpEnabledAt: now,
        lastTotpLoginStep: totpClaim.lastTotpStep,
      });

      await AdminSetup.updateOne(
        { _id: setupLock._id },
        {
          $set: {
            adminId: admin._id,
            setupKeyDisabled: true,
            isCompleted: true,
            completedAt: now,
            pendingRegistrationId: null,
           setupStartedAt: null,
          },
        }
      );

    } catch (error) {
     if (admin) {
  await AdminSetup.updateOne(
    { _id: setupLock._id },
    {
      $set: {
        adminId: admin._id,
        isCompleted: true,
        setupKeyDisabled: true,
        completedAt: new Date(),
        pendingRegistrationId: null,
        setupStartedAt: null,
      },
    }
  );

         } else {
  await AdminSetup.updateOne(
    { _id: setupLock._id, adminId: null },
    {
      $set: {
        isCompleted: false,
        completedAt: null,
        setupStartedAt: null,
      },
    }
  );

  await PendingAdminRegistration.updateOne(
    {
      _id: pendingAdmin._id,
      totpVerifiedAt: { $ne: null },
    },
    {
      $set: {
        totpVerifiedAt: null,
        totpAttempts: 0,
      },
    }
  );
}

      throw error;
    }

    await PendingAdminRegistration.deleteOne({
      _id: pendingAdmin._id,
    });

    return res.status(201).json({
      success: true,
      message: "First Admin created successfully. Authenticator is enabled.",
      admin: {
        id: admin._id,
        firstName: admin.firstName,
        lastName: admin.lastName,
        email: admin.email,
        phone: admin.phone,
        role: admin.role,
        isVerified: admin.isVerified,
        isTotpEnabled: admin.isTotpEnabled,
      },
    });

  } catch (error) {
    console.error("VERIFY FIRST ADMIN TOTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
};


const resetAdminSetupForDevelopment = async (req, res) => {
  try {
    // DEVELOPMENT ONLY - REMOVE BEFORE PRODUCTION
    if (process.env.NODE_ENV !== "development") {
      return res.status(404).json({
        success: false,
        message: "Route not found.",
      });
    }

    const { resetKey, confirmation } = req.body;

    if (
      !process.env.ADMIN_RESET_KEY ||
      typeof resetKey !== "string" ||
      resetKey !== process.env.ADMIN_RESET_KEY ||
      confirmation !== "RESET_ALL_ADMINS"
    ) {
      return res.status(403).json({
        success: false,
        message: "Invalid reset authorization.",
      });
    }

    await Admin.deleteMany({});
    await PendingAdminRegistration.deleteMany({});

    await AdminSetup.findOneAndUpdate(
      { setupName: "first-admin" },
      {
      $set: {
  isCompleted: false,
  setupKeyDisabled: false,
  completedAt: null,
  adminId: null,
  pendingRegistrationId: null,
  setupStartedAt: null,
},
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Development Admin setup has been reset successfully.",
    });

    // END DEVELOPMENT ONLY
  } catch (error) {
    console.log("ADMIN DEVELOPMENT RESET ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Development reset failed.",
    });
  }
};

const requestAdminDeletion = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required.",
      });
    }

    const { adminId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(adminId)) {
      return res.status(400).json({
        success: false,
        message: "Valid Admin ID is required.",
      });
    }

    // Admin cannot delete their own account
    if (String(adminId) === String(req.admin._id)) {
      return res.status(403).json({
        success: false,
        message: "You cannot delete your own account.",
      });
    }

    // Identify Super Admin
    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
    });

    if (!setup?.adminId) {
      return res.status(403).json({
        success: false,
        message: "Super Admin setup not found.",
      });
    }

    // Super Admin cannot be deleted
    if (String(adminId) === String(setup.adminId)) {
      return res.status(403).json({
        success: false,
        message: "Super Admin account cannot be deleted.",
      });
    }

    const targetAdmin = await Admin.findById(adminId);

    if (!targetAdmin) {
      return res.status(404).json({
        success: false,
        message: "Admin not found.",
      });
    }

    const firstAdmin = await Admin.findById(setup.adminId);

    if (
      !firstAdmin ||
      !firstAdmin.isVerified ||
      firstAdmin.isBlocked ||
      !firstAdmin.isTotpEnabled
    ) {
      return res.status(403).json({
        success: false,
        message: "Super Admin is not authorized.",
      });
    }

    const now = new Date();

    const existingRequest = await PendingAdminDeletion.findOne({
      targetAdmin: targetAdmin._id,
      status: "pending",
      expiresAt: { $gt: now },
    });

    if (existingRequest) {
      return res.status(409).json({
        success: false,
        message: "Deletion request is already pending.",
      });
    }

    const otp = generateOTP();
    const otpExpiresAt = new Date(now.getTime() + 2 * 60 * 1000);

    const deletionRequest = await PendingAdminDeletion.create({
      targetAdmin: targetAdmin._id,
      requestedBy: req.admin._id,
      approvalOtpHash: hashOTP(otp),
      approvalOtpExpiresAt: otpExpiresAt,
      expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
    });

    await createEmailJob({
      jobId: crypto.randomUUID(),
      type: "sendAdminApprovalOTP",
      recipient: firstAdmin.email,
      payload: {
        email: targetAdmin.email,
        otp,
      },
      jobExpiresAt: otpExpiresAt,
      maxAttempts: 5,
    });

    return res.status(200).json({
      success: true,
      message: "Admin deletion request submitted. Approval OTP sent to Super Admin.",
      requestId: deletionRequest._id,
    });

  } catch (error) {
    console.error("REQUEST ADMIN DELETION ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};

const approveAdminDeletion = async (req, res) => {
  try {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const { requestId, otp, totpToken } = req.body;

    if (
      !mongoose.Types.ObjectId.isValid(requestId) ||
      typeof otp !== "string" ||
      typeof totpToken !== "string" ||
      !/^\d{6}$/.test(otp.trim()) ||
      !/^\d{6}$/.test(totpToken.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid request ID, OTP and Authenticator code are required.",
      });
    }

    const setup = await AdminSetup.findOne({
      setupName: "first-admin",
      isCompleted: true,
      adminId: req.admin._id,
    });

    if (!setup) {
      return res.status(403).json({
        success: false,
        message: "Only Super Admin can approve deletion.",
      });
    }

    const firstAdmin = await Admin.findById(setup.adminId)
      .select("+totpSecret +lastTotpApprovalStep");

    if (
      !firstAdmin ||
      !firstAdmin.isVerified ||
      firstAdmin.isBlocked ||
      !firstAdmin.isTotpEnabled ||
      !firstAdmin.totpSecret
    ) {
      return res.status(403).json({
        success: false,
        message: "Super Admin Authenticator is not authorized.",
      });
    }

    const request = await PendingAdminDeletion.findOne({
      _id: requestId,
      status: "pending",
      expiresAt: { $gt: new Date() },
    });

    if (!request) {
      return res.status(404).json({
        success: false,
        message: "Pending deletion request not found or expired.",
      });
    }

    if (
      String(request.targetAdmin) === String(setup.adminId) ||
      String(request.targetAdmin) === String(firstAdmin._id)
    ) {
      return res.status(403).json({
        success: false,
        message: "Super Admin cannot be deleted.",
      });
    }

    if (
      !request.approvalOtpExpiresAt ||
      request.approvalOtpExpiresAt <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Approval OTP expired.",
      });
    }

    if (request.approvalOtpAttempts >= 3 ||
        request.approvalTotpAttempts >= 3) {
      return res.status(429).json({
        success: false,
        message: "Maximum verification attempts reached.",
      });
    }

    if (hashOTP(otp.trim()) !== request.approvalOtpHash) {
      const failed = await PendingAdminDeletion.findOneAndUpdate(
        {
          _id: request._id,
          status: "pending",
          approvalOtpHash: request.approvalOtpHash,
          approvalOtpAttempts: { $lt: 3 },
        },
        { $inc: { approvalOtpAttempts: 1 } },
        { new: true }
      );

      return res.status(400).json({
        success: false,
        message: "Invalid approval OTP.",
        remainingAttempts: failed
          ? Math.max(0, 3 - failed.approvalOtpAttempts)
          : 0,
      });
    }

    const secret = decryptTOTPSecret(firstAdmin.totpSecret);
    const acceptedStep = verifyTOTPWithStep(secret, totpToken.trim());

    if (acceptedStep === null) {
      const failed = await PendingAdminDeletion.findOneAndUpdate(
        {
          _id: request._id,
          status: "pending",
          approvalTotpAttempts: { $lt: 3 },
        },
        { $inc: { approvalTotpAttempts: 1 } },
        { new: true }
      );

      return res.status(400).json({
        success: false,
        message: "Invalid Authenticator code.",
        remainingAttempts: failed
          ? Math.max(0, 3 - failed.approvalTotpAttempts)
          : 0,
      });
    }

    const consumedStep = await Admin.findOneAndUpdate(
      {
        _id: firstAdmin._id,
        isVerified: true,
        isBlocked: false,
        isTotpEnabled: true,
        $or: [
          { lastTotpApprovalStep: { $lt: acceptedStep } },
          { lastTotpApprovalStep: { $exists: false } },
        ],
      },
      { $set: { lastTotpApprovalStep: acceptedStep } },
      { new: true }
    );

    if (!consumedStep) {
      return res.status(409).json({
        success: false,
        message: "Authenticator code already used. Please wait for a new code.",
      });
    }

    const approvedRequest = await PendingAdminDeletion.findOneAndUpdate(
      {
        _id: request._id,
        status: "pending",
        approvalOtpHash: request.approvalOtpHash,
        approvalOtpExpiresAt: { $gt: new Date() },
        approvalOtpAttempts: { $lt: 3 },
        approvalTotpAttempts: { $lt: 3 },
      },
      {
        $set: {
          status: "approved",
          approvalVerifiedAt: new Date(),
          approvalTotpVerifiedAt: new Date(),
          approvalOtpHash: null,
          approvalOtpExpiresAt: null,
        },
      },
      { new: true }
    );

    if (!approvedRequest) {
      return res.status(409).json({
        success: false,
        message: "Deletion request is no longer available.",
      });
    }

    // Delete only the approved target Admin

    if (String(approvedRequest.targetAdmin) === String(setup.adminId)) {
  return res.status(403).json({
    success: false,
    message: "Super Admin account cannot be deleted.",
  });
}

const deletedAdmin = await Admin.findByIdAndDelete(
  approvedRequest.targetAdmin
);
   
   
    if (!deletedAdmin) {
      return res.status(404).json({
        success: false,
        message: "Target Admin not found or could not be deleted.",
      });
    }

    await PendingAdminDeletion.updateOne(
      { _id: approvedRequest._id, status: "approved" },
      { $set: { status: "completed" } }
    );

    return res.status(200).json({
      success: true,
      message: "Admin deleted successfully after Super Admin approval.",
    });

  } catch (error) {
    console.error("APPROVE ADMIN DELETION ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Server Error.",
    });
  }
};


module.exports = { createAdmin,verifyAdminOTP,resendFirstAdminOTP,resendAdminOTP,verifyFirstAdminOTP,verifyAdminTOTPLogin,setupFirstAdminTOTP,setupCreatedAdminTOTP,
  verifyCreatedAdminTOTP,resendAdminApprovalOTP,requestAdminDeletion,approveAdminDeletion,
  loginAdmin,getAdminProfile,logoutAdmin, refreshAdminToken,resetAdminSetupForDevelopment,verifyAdminApprovalOTP,setupAdminBackupCodes,verifyFirstAdminTOTPSetup,
  forgotAdminPassword,verifyForgotPasswordOTP,resetAdminPassword,resendForgotPasswordOTP,getCurrentAdmin,changeAdminPassword,setupAdminTOTP,verifyAdminTOTPSetup};