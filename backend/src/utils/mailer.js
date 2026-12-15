const nodemailer = require('nodemailer');

async function sendOtpEmail(email, otp, purpose = 'register') {
  console.log(`[DEV OTP] ${purpose === 'reset' ? 'Password reset' : 'Registration'} OTP for ${email}: ${otp}`);

  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return { delivered: false, devOtp: otp };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject: purpose === 'reset'
      ? 'Quantora AI password reset OTP'
      : 'Verify your Quantora AI account',
    text: `Your Quantora AI ${purpose === 'reset' ? 'password reset' : 'registration'} OTP is ${otp}. It expires in 10 minutes.`,
  });

  return { delivered: true };
}

module.exports = { sendOtpEmail };
