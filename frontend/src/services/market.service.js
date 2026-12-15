import { apiRequest } from './api';

export async function fetchQuotes(market, symbols = []) {
  const params = new URLSearchParams();
  if (market) params.set('market', market);
  if (Array.isArray(symbols) && symbols.length > 0) {
    params.set('symbols', symbols.join(','));
  }
  const qs = params.toString();
  const data = await apiRequest(`/market/quotes${qs ? `?${qs}` : ''}`);
  return data.quotes || [];
}

export async function fetchQuoteBySymbol(symbol, market) {
  const query = market ? `?market=${encodeURIComponent(market)}` : '';
  const data = await apiRequest(`/market/quotes/${encodeURIComponent(symbol)}${query}`);
  return data.quote;
}

export async function fetchSymbolHistory(symbol, market, limit = 40, interval = '15m') {
  const params = new URLSearchParams({
    symbol,
    limit: String(limit),
    interval,
  });
  if (market) params.set('market', market);
  const data = await apiRequest(`/market/history?${params.toString()}`);
  return data.bars || [];
}

export async function fetchCompanyOverview(symbol, market) {
  const params = new URLSearchParams({ symbol });
  if (market) params.set('market', market);
  const data = await apiRequest(`/market/company?${params.toString()}`);
  return data.company || null;
}

export async function searchMarketSymbols(query, market) {
  const clean = String(query || '').trim();
  if (!clean) return [];
  const params = new URLSearchParams({ q: clean });
  if (market) params.set('market', market);
  const data = await apiRequest(`/market/search?${params.toString()}`);
  return data.results || [];
}
