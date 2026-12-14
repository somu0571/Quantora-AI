import { apiRequest } from './api';

export async function fetchQuotes(market) {
  const query = market ? `?market=${encodeURIComponent(market)}` : '';
  const data = await apiRequest(`/market/quotes${query}`);
  return data.quotes || [];
}

export async function fetchQuoteBySymbol(symbol, market) {
  const query = market ? `?market=${encodeURIComponent(market)}` : '';
  const data = await apiRequest(`/market/quotes/${encodeURIComponent(symbol)}${query}`);
  return data.quote;
}