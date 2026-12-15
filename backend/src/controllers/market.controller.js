const {
  getRealQuotes,
  getRealQuote,
  getHistoricalBars,
  getCompanyOverview,
  searchSymbols,
} = require('../services/marketData.service');

async function index(req, res, next) {
  try {
    const extraSymbols = req.query.symbols
      ? String(req.query.symbols)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const quotes = await getRealQuotes(req.query.market, extraSymbols);
    return res.status(200).json({ quotes });
  } catch (err) {
    return next(err);
  }
}

async function show(req, res, next) {
  try {
    const quote = await getRealQuote(req.params.symbol, req.query.market);
    return res.status(200).json({ quote });
  } catch (err) {
    return next(err);
  }
}

async function history(req, res, next) {
  try {
    const { symbol, market, limit, interval } = req.query;
    if (!symbol) {
      return res.status(400).json({ error: 'symbol query parameter is required' });
    }
    const bars = await getHistoricalBars(symbol, market, interval || '15m', limit || 120);
    return res.status(200).json({ symbol: String(symbol).toUpperCase(), market, bars });
  } catch (err) {
    return next(err);
  }
}

async function company(req, res, next) {
  try {
    const { symbol, market } = req.query;
    if (!symbol) {
      return res.status(400).json({ error: 'symbol query parameter is required' });
    }
    const overview = await getCompanyOverview(symbol, market);
    return res.status(200).json({ company: overview });
  } catch (err) {
    return next(err);
  }
}

async function search(req, res, next) {
  try {
    const { q, market } = req.query;
    if (!q || !String(q).trim()) {
      return res.status(200).json({ results: [] });
    }
    const results = await searchSymbols(q, market);
    return res.status(200).json({ results });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  index,
  show,
  history,
  company,
  search,
};
