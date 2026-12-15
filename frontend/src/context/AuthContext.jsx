import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../services/api';
import { authenticateWithGoogle } from '../services/auth.service';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    const activeToken = getStoredToken();
    if (!activeToken) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest('/auth/me', { requiresAuth: true });
      setUser(data.user);
    } catch {
      setStoredToken(null);
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [token, loadMe]);

  async function login(email, password) {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  async function register(name, email, password) {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: { name, email, password },
      token: null,
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  async function sendRegisterOtp(name, email, password) {
    return apiRequest('/auth/register/send-otp', {
      method: 'POST',
      body: { name, email, password },
      token: null,
    });
  }

  async function verifyRegisterOtp(email, otp) {
    const data = await apiRequest('/auth/register/verify-otp', {
      method: 'POST',
      body: { email, otp },
      token: null,
    });
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  async function googleAuth(payload) {
    const data = await authenticateWithGoogle(payload);
    setStoredToken(data.token);
    setToken(data.token);
    setUser(data.user);
    return data;
  }

  async function sendResetOtp(email) {
    return apiRequest('/auth/forgot-password/send-otp', {
      method: 'POST',
      body: { email },
      token: null,
    });
  }

  async function resetPassword(email, otp, newPassword) {
    return apiRequest('/auth/forgot-password/reset', {
      method: 'POST',
      body: { email, otp, newPassword },
      token: null,
    });
  }

  const logout = useCallback(() => {
    setStoredToken(null);
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(token && user),
        login,
        register,
        sendRegisterOtp,
        verifyRegisterOtp,
        googleAuth,
        sendResetOtp,
        resetPassword,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}