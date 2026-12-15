const authService = require('../services/auth.service');

async function register(req, res, next) {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({
        error: 'Name, valid email, and password (min 8 chars) are required',
      });
    }

    const result = await authService.registerUser({ name, email, password });
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const result = await authService.loginUser({ email, password });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function me(req, res, next) {
  try {
    const user = await authService.getCurrentUser(req.user.userId);
    return res.status(200).json({ user });
  } catch (err) {
    return next(err);
  }
}

async function sendRegisterOtp(req, res, next) {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password || password.length < 8) {
      return res.status(400).json({ error: 'Name, valid email, and password (min 8 chars) are required' });
    }
    return res.status(200).json(await authService.sendRegisterOtp({ name, email, password }));
  } catch (err) { return next(err); }
}

async function verifyRegisterOtp(req, res, next) {
  try {
    const { email, otp } = req.body;
    if (!email || !/^\d{6}$/.test(String(otp))) return res.status(400).json({ error: 'Email and valid 6-digit OTP are required' });
    return res.status(200).json(await authService.verifyRegisterOtp({ email, otp }));
  } catch (err) { return next(err); }
}

async function googleAuth(req, res, next) {
  try {
    const body = req.body || {};
    const token = body.idToken || body.credential || body.token;
    return res.status(200).json(await authService.googleAuth({
      idToken: token,
      credential: body.credential,
      token: body.token,
      accessToken: body.accessToken,
      email: body.email,
      name: body.name,
      googleId: body.googleId,
    }));
  } catch (err) { return next(err); }
}

async function sendForgotPasswordOtp(req, res, next) {
  try {
    if (!req.body.email) return res.status(400).json({ error: 'Email is required' });
    return res.status(200).json(await authService.sendForgotPasswordOtp({ email: req.body.email }));
  } catch (err) { return next(err); }
}

async function resetPassword(req, res, next) {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !/^\d{6}$/.test(String(otp)) || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'Email, 6-digit OTP, and new password (min 8 chars) are required' });
    }
    return res.status(200).json(await authService.resetPassword({ email, otp, newPassword }));
  } catch (err) { return next(err); }
}

module.exports = {
  register,
  login,
  me,
  sendRegisterOtp,
  verifyRegisterOtp,
  googleAuth,
  sendForgotPasswordOtp,
  resetPassword,
};