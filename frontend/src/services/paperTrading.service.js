import { apiRequest } from './api';

export async function fetchPaperPortfolios() {
  const data = await apiRequest('/paper/portfolios', { requiresAuth: true });
  return data.portfolios || [];
}

export async function placePaperOrder(orderPayload) {
  return apiRequest('/paper/orders', {
    method: 'POST',
    body: orderPayload,
    requiresAuth: true,
  });
}

export async function fetchPaperOrders(portfolioId) {
  const query = portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}` : '';
  const data = await apiRequest(`/paper/orders${query}`, { requiresAuth: true });
  return data.orders || [];
}

export async function fetchPaperSetupTagStats(portfolioId) {
  const query = portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}` : '';
  const data = await apiRequest(`/paper/stats/setup-tags${query}`, { requiresAuth: true });
  return data.stats || [];
}