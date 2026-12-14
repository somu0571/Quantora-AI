const BASE_QUOTES = {
  // Indian Market (IN - INR)
  RELIANCE: { symbol: 'RELIANCE', market: 'IN', currency: 'INR', name: 'Reliance Industries Ltd', price: 2945.5 },
  TCS: { symbol: 'TCS', market: 'IN', currency: 'INR', name: 'Tata Consultancy Services', price: 4120.0 },
  HDFCBANK: { symbol: 'HDFCBANK', market: 'IN', currency: 'INR', name: 'HDFC Bank Ltd', price: 1685.25 },
  INFY: { symbol: 'INFY', market: 'IN', currency: 'INR', name: 'Infosys Ltd', price: 1840.8 },
  ICICIBANK: { symbol: 'ICICIBANK', market: 'IN', currency: 'INR', name: 'ICICI Bank Ltd', price: 1290.4 },

  // US Market (US - USD)
  AAPL: { symbol: 'AAPL', market: 'US', currency: 'USD', name: 'Apple Inc.', price: 228.5 },
  MSFT: { symbol: 'MSFT', market: 'US', currency: 'USD', name: 'Microsoft Corp.', price: 432.1 },
  NVDA: { symbol: 'NVDA', market: 'US', currency: 'USD', name: 'NVIDIA Corp.', price: 138.75 },
  GOOGL: { symbol: 'GOOGL', market: 'US', currency: 'USD', name: 'Alphabet Inc.', price: 176.4 },
  TSLA: { symbol: 'TSLA', market: 'US', currency: 'USD', name: 'Tesla Inc.', price: 254.2 },
};

function getQuote(symbol, market) {
  const normalizedSymbol = String(symbol || '').toUpperCase().trim();
  const base = BASE_QUOTES[normalizedSymbol];

  if (!base) {
    const fallbackMarket = market === 'IN' || market === 'US' ? market : 'US';
    const fallbackCurrency = fallbackMarket === 'IN' ? 'INR' : 'USD';
    const fallbackPrice = fallbackMarket === 'IN' ? 500 : 100;

    return {
      symbol: normalizedSymbol,
      market: fallbackMarket,
      currency: fallbackCurrency,
      name: normalizedSymbol,
      price: fallbackPrice,
      timestamp: new Date().toISOString(),
      source: 'simulated-fallback',
    };
  }

  // Slight +/- 0.35% simulated tick variation
  const deltaPct = (Math.random() - 0.5) * 0.007;
  const livePrice = Number((base.price * (1 + deltaPct)).toFixed(2));

  return {
    ...base,
    price: livePrice,
    timestamp: new Date().toISOString(),
    source: 'simulated-feed',
  };
}

function listQuotes(market) {
  const normalizedMarket = market ? String(market).toUpperCase().trim() : null;
  return Object.values(BASE_QUOTES)
    .filter((item) => (!normalizedMarket ? true : item.market === normalizedMarket))
    .map((item) => getQuote(item.symbol, item.market));
}

module.exports = {
  getQuote,
  listQuotes,
};