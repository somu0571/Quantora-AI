const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Portfolio = require('../models/Portfolio');

function signToken(user) {
  return jwt.sign(
    { userId: user._id.toString(), email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function formatUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

async function registerUser({ name, email, password }) {
  const normalizedEmail = email.toLowerCase().trim();

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    const err = new Error('Email is already registered');
    err.statusCode = 409;
    throw err;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const createdUser = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
  });

  await Portfolio.insertMany([
    {
      userId: createdUser._id,
      name: 'India Paper Portfolio',
      market: 'IN',
      mode: 'PAPER',
      currency: 'INR',
      cashBalance: 1000000,
    },
    {
      userId: createdUser._id,
      name: 'US Paper Portfolio',
      market: 'US',
      mode: 'PAPER',
      currency: 'USD',
      cashBalance: 100000,
    },
  ]);

  const token = signToken(createdUser);

  return {
    token,
    user: formatUser(createdUser),
  };
}

async function loginUser({ email, password }) {
  const normalizedEmail = email.toLowerCase().trim();

  const user = await User.findOne({ email: normalizedEmail });
  if (!user) {
    const err = new Error('Invalid email or password');
    err.statusCode = 401;
    throw err;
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

module.exports = {
  registerUser,
  loginUser,
  getCurrentUser,
};