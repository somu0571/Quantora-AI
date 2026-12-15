import { apiRequest } from './api';

export async function authenticateWithGoogle({ idToken, credential, token, accessToken }) {
  const resolvedIdToken = idToken || credential || token;
  const body = accessToken
    ? { accessToken }
    : {
        idToken: resolvedIdToken,
        credential: credential || resolvedIdToken,
      };

  return apiRequest('/auth/google', {
    method: 'POST',
    body,
    token: null,
  });
}
