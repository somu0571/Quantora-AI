const API_BASE_URL = import.meta.env.VITE_API_URL
  ?? (import.meta.env.PROD ? '' : 'http://localhost:4000/api/v1');
const API_PREFIX = API_BASE_URL ? '' : '/api/v1';
const TOKEN_KEYS = ['token', 'authToken', 'accessToken', 'quantora_token'];

export function getStoredToken() {
  return localStorage.getItem('token')
    || localStorage.getItem('authToken')
    || localStorage.getItem('accessToken')
    || localStorage.getItem('quantora_token');
}

export function setStoredToken(token) {
  TOKEN_KEYS.forEach((key) => {
    localStorage.removeItem(key);
  });
  if (token) localStorage.setItem('quantora_token', token);
}

export function isUnauthorizedError(error) {
  return error?.status === 401 || error?.code === 'AUTH_REQUIRED';
}

function dispatchUnauthorized() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('quantora:unauthorized'));
  }
}

export async function apiRequest(endpoint, {
  method = 'GET',
  body,
  token,
  requiresAuth = false,
} = {}) {
  const authToken = token !== undefined ? token : getStoredToken();
  if (requiresAuth && !authToken) {
    const error = new Error('Authentication required');
    error.status = 401;
    error.code = 'AUTH_REQUIRED';
    dispatchUnauthorized();
    throw error;
  }
  const headers = {
    'Content-Type': 'application/json',
  };

  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const response = await fetch(`${API_BASE_URL}${API_PREFIX}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (requiresAuth && response.status === 401) dispatchUnauthorized();
    const error = new Error(data.error || `Request failed with status ${response.status}`);
    error.status = response.status;
    throw error;
  }

  return data;
}