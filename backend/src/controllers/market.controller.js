const { getQuote, listQuotes } = require('../services/market.service');

function index(req, res) {
  const quotes = listQuotes(req.query.market);
  return res.status(200).json({ quotes });
}

function show(req, res) {
  const quote = getQuote(req.params.symbol, req.query.market);
  return res.status(200).json({ quote });
}

module.exports = {
  index,
  show,
};