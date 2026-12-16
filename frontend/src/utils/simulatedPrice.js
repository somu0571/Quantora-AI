function getSymbolPhase(market, symbol) {
  const value = `${market}:${symbol}`.toUpperCase();
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return (hash / 0xffffffff) * Math.PI * 2;
}

export function getSimulatedPrice(basePrice, market, symbol, timestamp = Date.now()) {
  const base = Number(basePrice);
  if (!Number.isFinite(base) || base <= 0) return null;

  const phase = getSymbolPhase(market, symbol);
  const seconds = Number(timestamp) / 1000;
  const movement = Math.sin(seconds * 1.3 + phase) * 0.00022
    + Math.sin(seconds * 0.53 + phase * 1.9) * 0.00013;
  return base * (1 + movement);
}

export function getSimulatedQuote(quote, timestamp = Date.now()) {
  if (!quote) return null;
  const price = getSimulatedPrice(quote.price, quote.market, quote.symbol, timestamp);
  if (price === null) return quote;

  const currentPrice = Number(quote.price);
  const reportedClose = Number(quote.previousClose);
  const reportedChange = Number(quote.change);
  const reportedPercent = Number(quote.changePercent);
  let previousClose = currentPrice;
  if (Number.isFinite(reportedClose) && reportedClose > 0) {
    previousClose = reportedClose;
  } else if (Number.isFinite(reportedChange) && currentPrice - reportedChange > 0) {
    previousClose = currentPrice - reportedChange;
  } else if (Number.isFinite(reportedPercent) && reportedPercent > -100) {
    previousClose = currentPrice / (1 + reportedPercent / 100);
  }
  return {
    ...quote,
    realPrice: currentPrice,
    price,
    change: price - previousClose,
    changePercent: ((price / previousClose) - 1) * 100,
    source: 'simulated',
    isSimulated: true,
  };
}
