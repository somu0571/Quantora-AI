const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Portfolio = require('../models/Portfolio');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { sendOtpEmail } = require('../utils/mailer');

function formatUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    authProvider: user.authProvider,
    avatar: user.avatar,
  };
}

async function provisionPortfolios(userId) {
  const existing = await Portfolio.find({ userId }).select('market');
  const existingMarkets = new Set(existing.map((p) => p.market));
  const toCreate = [];
  if (!existingMarkets.has('IN')) {
    toCreate.push({
      userId,
      name: 'India Paper Portfolio',
      market: 'IN',
      mode: 'PAPER',
      currency: 'INR',
      cashBalance: 1000000,
      startingCapital: 1000000,
    });
  }
  if (!existingMarkets.has('US')) {
    toCreate.push({
      userId,
      name: 'US Paper Portfolio',
      market: 'US',
      mode: 'PAPER',
      currency: 'USD',
      cashBalance: 100000,
      startingCapital: 100000,
    });
  }
  if (toCreate.length) await Portfolio.insertMany(toCreate);
}

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function googleAuthError(message, statusCode = 401) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function describeGoogleTokenError(error) {
  const reason = String(error?.message || '');
  if (/audience|recipient|aud\b/i.test(reason)) {
    return 'Google ID token audience mismatch. Ensure VITE_GOOGLE_CLIENT_ID matches GOOGLE_CLIENT_ID.';
  }
  if (/expired|too late|expir/i.test(reason)) {
    return 'Google ID token has expired. Please try signing in again.';
  }
  if (/issuer|iss\b/i.test(reason)) {
    return 'Google ID token has an invalid issuer and could not be verified.';
  }
  const detail = reason.replace(/[\r\n]/g, ' ').slice(0, 180);
  return detail
    ? `Google ID token verification failed: ${detail}`
    : 'Google ID token verification failed. Please try signing in again.';
}

async function resolveGoogleIdentity({ idToken, credential, token, accessToken, email, name, googleId }) {
  const idTokenValue = idToken || credential || token;
  if (idTokenValue) {
    if (!process.env.GOOGLE_CLIENT_ID) {
      throw googleAuthError('Google ID token verification is not configured. Set GOOGLE_CLIENT_ID on the backend.', 503);
    }
    let payload;
    try {
      const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
      const ticket = await client.verifyIdToken({
        idToken: idTokenValue,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch (error) {
      throw googleAuthError(describeGoogleTokenError(error));
    }
    if (!payload?.email) {
      throw googleAuthError('Verified Google ID token did not include an email address.');
    }
    if (payload.email_verified === false) {
      throw googleAuthError('The email address on this Google account is not verified.');
    }
    return {
      email: payload.email,
      name: payload.name,
      googleId: payload.sub,
      avatar: payload.picture,
    };
  }

  if (accessToken) {
    let response;
    try {
      response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch (error) {
      throw googleAuthError(`Could not reach Google userinfo: ${String(error.message || 'network error').slice(0, 160)}`, 502);
    }
    if (!response.ok) {
      const status = response.status;
      const message = status === 401
        ? 'Google access token is invalid or expired. Please sign in again.'
        : `Google userinfo request failed with status ${status}.`;
      throw googleAuthError(message, status === 401 ? 401 : 502);
    }
    let profile;
    try {
      profile = await response.json();
    } catch {
      throw googleAuthError('Google userinfo returned an invalid response.', 502);
    }
    if (!profile?.email) {
      throw googleAuthError('Google userinfo did not include an email address.');
    }
    if (profile.email_verified === false) {
      throw googleAuthError('The email address on this Google account is not verified.');
    }
    return {
      email: profile.email,
      name: profile.name,
      googleId: profile.sub,
      avatar: profile.picture,
    };
  }

  if (email && name && googleId) {
    return { email, name, googleId, avatar: null };
  }
  throw googleAuthError(
    'Google identity is missing. Send an ID token (idToken, credential, or token), an accessToken, or email, name, and googleId.',
    400
  );
}

function signToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

async function sendRegisterOtp({ name, email, password }) {
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing?.isVerified) {
    const err = new Error('Email is already registered'); err.statusCode = 409; throw err;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const otp = generateOtp();
  const otpCodeHash = await bcrypt.hash(otp, 10);
  const fields = {
    name: name.trim(), email: normalizedEmail, passwordHash,
    authProvider: 'local', isVerified: false, otpCodeHash,
    otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000), otpPurpose: 'register',
  };
  const user = existing
    ? await User.findByIdAndUpdate(existing._id, fields, { new: true, runValidators: true })
    : await User.create(fields);
  await sendOtpEmail(normalizedEmail, otp, 'register');
  return { sent: true, email: normalizedEmail };
}

async function verifyRegisterOtp({ email, otp }) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });
  if (!user || user.otpPurpose !== 'register' || !user.otpCodeHash || !user.otpExpiresAt) {
    const err = new Error('No registration OTP request found'); err.statusCode = 400; throw err;
  }
  if (user.otpExpiresAt < new Date()) {
    const err = new Error('OTP has expired'); err.statusCode = 400; throw err;
  }
  if (!await bcrypt.compare(String(otp), user.otpCodeHash)) {
    const err = new Error('Invalid OTP'); err.statusCode = 400; throw err;
  }
  user.isVerified = true;
  user.otpCodeHash = null;
  user.otpExpiresAt = null;
  user.otpPurpose = null;
  await user.save();
  await provisionPortfolios(user._id);
  return { token: signToken(user), user: formatUser(user) };
}

async function googleAuth(identityInput) {
  const identity = await resolveGoogleIdentity(identityInput || {});
  const verifiedEmail = identity.email.toLowerCase().trim();
  const verifiedName = identity.name;
  const verifiedGoogleId = identity.googleId;
  let user = await User.findOne({ email: verifiedEmail });
  const isNewUser = !user;
  if (!user) {
    user = await User.create({
      name: verifiedName || verifiedEmail.split('@')[0],
      email: verifiedEmail, googleId: verifiedGoogleId,
      authProvider: 'google', isVerified: true, avatar: identity.avatar || null,
    });
  } else {
    if (verifiedGoogleId) user.googleId = verifiedGoogleId;
    if (verifiedName) user.name = verifiedName;
    if (identity.avatar) user.avatar = identity.avatar;
    user.authProvider = 'google';
    user.isVerified = true;
    await user.save();
  }
  await provisionPortfolios(user._id);
  return { token: signToken(user), user: formatUser(user), isNewUser };
}

async function loginUser({ email, password }) {
  const normalizedEmail = email.toLowerCase().trim();

  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    const err = new Error('Invalid email or password');
    err.statusCode = 401;
    throw err;
  }
  if (!user.isVerified) {
    const err = new Error('Please verify your email before logging in'); err.statusCode = 403; throw err;
  }
  if (!user.passwordHash) {
    const err = new Error('This account uses Google sign-in'); err.statusCode = 401; throw err;
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) {
    const err = new Error('Invalid email or password');
    err.statusCode = 401;
    throw err;
  }

  const token = signToken(user);

  return {
    token,
    user: formatUser(user),
  };
}

async function getCurrentUser(userId) {
  const user = await User.findById(userId).select('-passwordHash -mfaSecret');
  if (!user) {
    const err = new Error('User not found');
    err.statusCode = 404;
    throw err;
  }

  const portfolios = await Portfolio.find({ userId: user._id });

  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
    mfaEnabled: user.mfaEnabled,
    createdAt: user.createdAt,
    portfolios,
  };
}

async function sendForgotPasswordOtp({ email }) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });
  if (!user || !user.isVerified) {
    const err = new Error('If the account exists, a reset OTP will be sent');
    err.statusCode = 404;
    throw err;
  }
  const otp = generateOtp();
  user.otpCodeHash = await bcrypt.hash(otp, 10);
  user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
  user.otpPurpose = 'reset';
  await user.save();
  await sendOtpEmail(normalizedEmail, otp, 'reset');
  return { sent: true, email: normalizedEmail };
}

async function resetPassword({ email, otp, newPassword }) {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });
  if (!user || user.otpPurpose !== 'reset' || !user.otpCodeHash || !user.otpExpiresAt) {
    const err = new Error('No password reset OTP request found'); err.statusCode = 400; throw err;
  }
  if (user.otpExpiresAt < new Date()) {
    const err = new Error('OTP has expired'); err.statusCode = 400; throw err;
  }
  if (!await bcrypt.compare(String(otp), user.otpCodeHash)) {
    const err = new Error('Invalid OTP'); err.statusCode = 400; throw err;
  }
  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.authProvider = 'local';
  user.otpCodeHash = null;
  user.otpExpiresAt = null;
  user.otpPurpose = null;
  await user.save();
  return { reset: true };
}

module.exports = {
  registerUser: sendRegisterOtp,
  sendRegisterOtp,
  verifyRegisterOtp,
  googleAuth,
  sendForgotPasswordOtp,
  resetPassword,
  loginUser,
  getCurrentUser,
};