import { apiRequest } from './api';

export async function fetchPaperPortfolios() {
  const data = await apiRequest('/paper/portfolios');
  return data.portfolios || [];
}

export async function placePaperOrder(orderPayload) {
  return apiRequest('/paper/orders', {
    method: 'POST',
    body: orderPayload,
  });
}

export async function fetchPaperOrders(portfolioId) {
  const query = portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}` : '';
  const data = await apiRequest(`/paper/orders${query}`);
  return data.orders || [];
}