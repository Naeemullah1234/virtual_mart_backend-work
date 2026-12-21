const nodemailer = require("nodemailer");


const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false,
  requireTLS: true,
  tls: {
    minVersion: "TLSv1.2",
  },
  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 30000,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});


const sendOTPEmail = async (
  email,
  otp,
  purpose = "verification",
  expiryMinutes = 2
) => {
  try {
    const isPasswordReset = purpose === "forgotPassword";

    const mailOptions = {
      from: `"Check Mart" <${process.env.EMAIL_USER}>`,
      to: email,

      subject: isPasswordReset
        ? "Check Mart Password Reset OTP"
        : "Check Mart Email Verification OTP",

      html: `
        <div style="font-family: Arial, sans-serif;">
          <h2>Check Mart</h2>

          <p>
            ${
              isPasswordReset
                ? "Your password reset OTP is:"
                : "Your email verification OTP is:"
            }
          </p>

          <h1 style="letter-spacing: 5px;">${otp}</h1>

          <p>
          This OTP will expire in <strong>${expiryMinutes} minutes</strong>.
          </p>

          <p>Please do not share this OTP with anyone.</p>

          <p>If you did not request this OTP, please ignore this email.</p>
        </div>
      `,
    };

    await transporter.sendMail(mailOptions);

  } catch (error) {
    console.log("EMAIL ERROR:", error.message);
    throw error;
  }
};

const sendAdminLoginLockoutAlert = async (email, lockUntil) => {
  try {
    const mailOptions = {
      from: `"Check Mart Security" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: "Admin Security Alert - Temporary Login Lockout",

      html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
          <h2>Check Mart Security Alert</h2>

          <p>Your Admin account has been temporarily locked.</p>

          <p>
            Reason: 5 unsuccessful password attempts within 30 minutes.
          </p>

          <p>
            Your account will automatically unlock at:
            <strong>${new Date(lockUntil).toLocaleString()}</strong>
          </p>

          <p>
            If you did not attempt these logins, please contact your
            system administrator.
          </p>

          <p>Regards,<br>Check Mart Security Team</p>
        </div>
      `,
    };

    await transporter.sendMail(mailOptions);

  } catch (error) {
    console.log("ADMIN LOCKOUT EMAIL ERROR:", error.message);
    throw error;
  }
};


   const sendInvoiceEmail = async (email, order, invoiceUrl) => {
  try {
    let parsedUrl;

try {
  parsedUrl = new URL(invoiceUrl);
} catch {
  throw new Error("Invalid invoice URL.");
}

if (
  parsedUrl.protocol !== "https:" ||
  parsedUrl.hostname !== "res.cloudinary.com"
) {
  throw new Error("Untrusted invoice URL.");
}

const response = await fetch(parsedUrl.toString(), {
  redirect: "error",
  signal: AbortSignal.timeout(15000),
});

if (!response.ok) {
  const errorDetails = await response.text();

  console.error("CLOUDINARY DOWNLOAD STATUS:", response.status);
  console.error("CLOUDINARY DOWNLOAD URL:", invoiceUrl);
  console.error("CLOUDINARY DOWNLOAD ERROR:", errorDetails);

  throw new Error(
    `Unable to download invoice. HTTP Status: ${response.status}`
  );
}

    const invoiceBuffer = Buffer.from(
      await response.arrayBuffer()
    );

    const mailOptions = {
      from: `"Check Mart" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: `Check Mart Invoice - ${order.orderNumber}`,

      html: `
        <div style="font-family: Arial, sans-serif; color: #333;">
          <h2>Check Mart</h2>
          <p>Dear ${order.shippingAddress.fullName},</p>
          <p>Thank you for shopping with Check Mart.</p>
          <p>Your order has been placed successfully.</p>
          <p><strong>Order Number:</strong> ${order.orderNumber}</p>
          <p><strong>Grand Total:</strong> Rs. ${Number(order.grandTotal).toFixed(2)}</p>
          <p>Your invoice PDF is attached with this email.</p>
          <p>Regards,<br>Check Mart</p>
        </div>
      `,

      attachments: [
        {
          filename: `invoice-${order.orderNumber}.pdf`,
          content: invoiceBuffer,
          contentType: "application/pdf",
        },
      ],
    };

    await transporter.sendMail(mailOptions);

  } catch (error) {
    console.log("========== INVOICE EMAIL ERROR ==========");
    console.log(error);
    console.log("=========================================");
    throw error;
  }
};



const sendOrderStatusEmail = async (email, order, status) => {
  try {
    const statusMessages = {
      confirmed: "Your order has been confirmed.",
      processing: "Your order is now being prepared.",
      shipped: "Your order has been shipped.",
      delivered: "Your order has been delivered.",
      cancelled: "Your order has been cancelled.",
      pending: "Your order is pending.",
    };

    const mailOptions = {
      from: `"Check Mart" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: `Check Mart Order Update - ${order.orderNumber}`,
     
html: `
  <div style="font-family: Arial, sans-serif; color: #333; line-height: 1.6;">
    <h2>Check Mart</h2>

    <p>Dear ${order.shippingAddress.fullName},</p>

    <p>
      <strong>Your Order Number:</strong>
      ${order.orderNumber}
    </p>

    <p>
      Is <strong>${status.toUpperCase()}</strong>
    </p>

    <p>
      <strong>Your Order Amount Is:</strong>
      Rs. ${Number(order.grandTotal).toFixed(2)}
    </p>

    <p>
      Regards,<br>
      Check Mart
    </p>
  </div>
`,

    };

    await transporter.sendMail(mailOptions);
  } catch (error) {
    console.log("ORDER STATUS EMAIL ERROR:", error);
    throw error;
  }
};



module.exports = {
  sendOTPEmail,
   sendInvoiceEmail,
   sendOrderStatusEmail,
   sendAdminLoginLockoutAlert
};