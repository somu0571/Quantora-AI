export function getPositionLtp(position, {
  market,
  quotes = [],
  tickPrices = {},
  activeSymbol,
  activeQuote,
  activeTick,
} = {}) {
  const symbol = position?.symbol;
  const positionKey = `${market}:${symbol}`;
  const quote = quotes.find((item) => item.symbol === symbol && (!item.market || item.market === market));
  const activeTickPrice = activeTick?.symbol === symbol
    && activeTick?.market === market
    && (!activeTick?.source || activeTick.source === 'yahoo-finance')
    ? activeTick.price
    : null;
  const liveQuotePrice = quote?.source && quote.source !== 'yahoo-finance' ? null : quote?.price;
  const chartQuotePrice = symbol === activeSymbol
    && (!activeQuote?.source || activeQuote.source === 'yahoo-finance')
    ? activeQuote?.price
    : null;
  const avgPrice = Number(position?.avgPrice ?? position?.avgBuyPrice);
  const candidates = [
    activeTickPrice,
    tickPrices[positionKey],
    liveQuotePrice,
    chartQuotePrice,
    position?.ltp,
    position?.currentPrice,
    avgPrice,
  ];

  for (const candidate of candidates) {
    const price = Number(candidate);
    if (Number.isFinite(price) && price > 0) return price;
  }
  return 0;
}

export function getPositionPnl(position, ltp) {
  const quantity = Number(position?.quantity) || 0;
  const averagePrice = Number(position?.avgPrice ?? position?.avgBuyPrice) || 0;
  const currentPrice = Number(ltp) || 0;
  const isShort = quantity < 0 || String(position?.side || '').toUpperCase() === 'SHORT';

  return isShort
    ? (averagePrice - currentPrice) * Math.abs(quantity)
    : (currentPrice - averagePrice) * quantity;
}

export function getPositionMarketValue(position, ltp) {
  const quantity = Number(position?.quantity) || 0;
  const isShort = quantity < 0 || String(position?.side || '').toUpperCase() === 'SHORT';
  const signedQuantity = isShort ? -Math.abs(quantity) : quantity;
  return signedQuantity * (Number(ltp) || 0);
}
