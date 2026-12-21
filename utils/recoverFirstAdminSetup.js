
const Admin = require("../models/admin.model");
const Customer = require("../models/customer.model");
const AdminSetup = require("../models/adminSetup.model");
const PendingAdminRegistration = require("../models/pendingAdminRegistration.model");
const User = require("../models/user.model");
const PendingCustomerRegistration = require("../models/pendingCustomerRegistration.model");

const recoverFirstAdminSetup = async () => {
  let setup = await AdminSetup.findOne({
    setupName: "first-admin",
  });

  if (!setup || setup.adminId) {
    return;
  }

  const pendingAdmin = setup.pendingRegistrationId
    ? await PendingAdminRegistration.findById(
        setup.pendingRegistrationId
      ).select("+totpSecretEncrypted")
    : null;

  if (!pendingAdmin) {
    const adminCount = await Admin.countDocuments();

    if (adminCount > 0) {
      throw new Error(
        "First Admin recovery required: setup is locked but pending registration is missing."
      );
    }

    if (setup.isCompleted) {
      await AdminSetup.updateOne(
        {
          _id: setup._id,
          isCompleted: true,
          adminId: null,
        },
        {
          $set: {
            isCompleted: false,
            completedAt: null,
            pendingRegistrationId: null,
            setupStartedAt: null,
          },
        }
      );
    }

    return;
  }

  // Check whether TOTP verification was completed
 const totpVerified =
  pendingAdmin.emailOtpVerifiedAt &&
  pendingAdmin.totpVerifiedAt &&
  pendingAdmin.totpSecretEncrypted &&
  pendingAdmin.expiresAt &&
  new Date() <= new Date(pendingAdmin.expiresAt) &&
  new Date(pendingAdmin.totpVerifiedAt) <=
    new Date(pendingAdmin.expiresAt);

  // If TOTP was not verified, release an incomplete setup lock
  if (!totpVerified) {
    if (setup.isCompleted) {
      const expired = pendingAdmin.expiresAt <= new Date();

      await AdminSetup.updateOne(
        {
          _id: setup._id,
          isCompleted: true,
          adminId: null,
          pendingRegistrationId: pendingAdmin._id,
        },
        {
          $set: {
            isCompleted: false,
            completedAt: null,
            ...(expired
              ? {
                  pendingRegistrationId: null,
                  setupStartedAt: null,
                }
              : {}),
          },
        }
      );

      if (expired) {
        await PendingAdminRegistration.deleteOne({
          _id: pendingAdmin._id,
        });
      }
    }

    return;
  }


  // Check Customer, User and Pending Customer duplication
const [existingCustomer, existingUser, existingPendingCustomer] =
  await Promise.all([
    Customer.findOne({
      $or: [
        { email: pendingAdmin.email },
        { phone: pendingAdmin.phone },
      ],
    }),

    User.findOne({
      role: "customer",
      $or: [
        { email: pendingAdmin.email },
        { phone: pendingAdmin.phone },
      ],
    }),

    PendingCustomerRegistration.findOne({
      expiresAt: { $gt: new Date() },
      $or: [
        { email: pendingAdmin.email },
        { phone: pendingAdmin.phone },
      ],
    }),
  ]);

if (existingCustomer || existingUser || existingPendingCustomer) {
  throw new Error(
    "First Admin recovery blocked: email or phone already belongs to a Customer."
  );
}

  // Check whether Admin was already created
  let admin = await Admin.findOne({
    email: pendingAdmin.email,
  }).select("+totpSecret");

  if (
    admin &&
    (
      admin.role !== "admin" ||
      admin.isVerified !== true ||
      admin.isBlocked === true ||
      admin.isTotpEnabled !== true ||
      admin.email !== pendingAdmin.email ||
      admin.phone !== pendingAdmin.phone ||
      admin.firstName !== pendingAdmin.firstName ||
      admin.lastName !== pendingAdmin.lastName ||
      admin.totpSecret !== pendingAdmin.totpSecretEncrypted
    )
  ) {
    throw new Error(
      "First Admin recovery blocked: existing Admin identity or TOTP does not match."
    );
  }

  if (!admin) {
    const adminCount = await Admin.countDocuments();

    if (adminCount > 0) {
      throw new Error(
        "First Admin recovery blocked: another Admin already exists."
      );
    }
  }

  // Acquire or confirm setup lock
  if (!setup.isCompleted) {
    const lock = await AdminSetup.findOneAndUpdate(
      {
        _id: setup._id,
        isCompleted: false,
        adminId: null,
        pendingRegistrationId: pendingAdmin._id,
      },
      {
        $set: {
          isCompleted: true,
          completedAt: new Date(),
        },
      },
      { new: true }
    );

    if (!lock) {
      setup = await AdminSetup.findById(setup._id);

      if (
        !setup ||
        !setup.isCompleted ||
        setup.adminId ||
        String(setup.pendingRegistrationId) !==
          String(pendingAdmin._id)
      ) {
        throw new Error(
          "First Admin recovery could not acquire setup lock."
        );
      }
    }
  }

  // Create Admin if creation did not complete before crash
  if (!admin) {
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
        totpEnabledAt: pendingAdmin.totpVerifiedAt,
        lastTotpLoginStep: pendingAdmin.lastTotpStep,
      });
    } catch (error) {
      if (error.code === 11000) {
        admin = await Admin.findOne({
          email: pendingAdmin.email,
        }).select("+totpSecret");

        if (!admin) {
          throw error;
        }
      } else {
        throw error;
      }
    }
  }

  // Verify recovered Admin before linking
  if (
    admin.role !== "admin" ||
    admin.isVerified !== true ||
    admin.isBlocked === true ||
    admin.isTotpEnabled !== true ||
    admin.email !== pendingAdmin.email ||
    admin.phone !== pendingAdmin.phone ||
    admin.firstName !== pendingAdmin.firstName ||
    admin.lastName !== pendingAdmin.lastName ||
    admin.totpSecret !== pendingAdmin.totpSecretEncrypted
  ) {
    throw new Error(
      "First Admin recovery blocked: Admin verification failed."
    );
  }

  // Link Admin to permanent setup record
  const linked = await AdminSetup.findOneAndUpdate(
    {
      _id: setup._id,
      isCompleted: true,
      adminId: null,
      pendingRegistrationId: pendingAdmin._id,
    },
    {
      $set: {
        adminId: admin._id,
        isCompleted: true,
        completedAt: new Date(),
        pendingRegistrationId: null,
        setupStartedAt: null,
        setupKeyDisabled: true,
      },
    },
    { new: true }
  );

  if (!linked) {
    const latestSetup = await AdminSetup.findById(setup._id);

    if (
      !latestSetup ||
      String(latestSetup.adminId) !== String(admin._id)
    ) {
      throw new Error(
        "First Admin recovery failed: setup record could not be linked."
      );
    }
  }

  await PendingAdminRegistration.deleteOne({
    _id: pendingAdmin._id,
  });

  console.log("First Admin setup recovery completed.");
};

module.exports = recoverFirstAdminSetup;
