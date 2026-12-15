const {
  getRealQuotes,
  getRealQuote,
  getHistoricalBars,
  getCompanyOverview,
  searchSymbols,
} = require('./marketData.service');

async function getQuote(symbol, market) {
  return getRealQuote(symbol, market);
}

async function listQuotes(market, extraSymbols) {
  return getRealQuotes(market, extraSymbols);
}

module.exports = {
  getQuote,
  listQuotes,
  getRealQuotes,
  getRealQuote,
  getHistoricalBars,
  getCompanyOverview,
  searchSymbols,
};
