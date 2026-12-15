const Portfolio = require('../models/Portfolio');
const Position = require('../models/Position');
const Order = require('../models/Order');
const { getRealQuote } = require('../services/marketData.service');

function roundMoney(value) {
  return Number(Number(value).toFixed(4));
}

function roundQty(value) {
  return Number(Number(value).toFixed(6));
}

async function executePaperOrder({ userId, portfolioId, symbol, side, type = 'MARKET', quantity, price }) {
  const normalizedSide = String(side || '').toUpperCase().trim();
  const normalizedType = String(type || 'MARKET').toUpperCase().trim();
  const normalizedSymbol = String(symbol || '').toUpperCase().trim();
  const qty = Number(quantity);

  if (!['BUY', 'SELL'].includes(normalizedSide)) {
    const err = new Error('Order side must be BUY or SELL');
    err.statusCode = 400;
    throw err;
  }

  if (!['MARKET', 'LIMIT', 'STOP_LOSS'].includes(normalizedType)) {
    const err = new Error('Invalid order type');
    err.statusCode = 400;
    throw err;
  }

  if (!normalizedSymbol || !Number.isFinite(qty) || qty <= 0) {
    const err = new Error('Valid symbol and positive quantity are required');
    err.statusCode = 400;
    throw err;
  }

  const portfolio = await Portfolio.findOne({ _id: portfolioId, userId });
  if (!portfolio) {
    const err = new Error('Portfolio not found for this user');
    err.statusCode = 404;
    throw err;
  }

  if (portfolio.mode !== 'PAPER') {
    const err = new Error('Portfolio is not in PAPER mode');
    err.statusCode = 400;
    throw err;
  }

  const quote = await getRealQuote(normalizedSymbol, portfolio.market);
  const executionPrice =
    normalizedType === 'MARKET'
      ? quote.price
      : Number(price || quote.price);

  if (!Number.isFinite(executionPrice) || executionPrice <= 0) {
    const err = new Error('Invalid execution price');
    err.statusCode = 400;
    throw err;
  }

  const totalValue = roundMoney(executionPrice * qty);
  const roundedQty = roundQty(qty);

  if (normalizedSide === 'BUY') {
    if (portfolio.cashBalance < totalValue) {
      const err = new Error(
        `Insufficient cash balance: need ${totalValue} ${portfolio.currency}, available ${portfolio.cashBalance} ${portfolio.currency}`
      );
      err.statusCode = 400;
      throw err;
    }

    portfolio.cashBalance = roundMoney(portfolio.cashBalance - totalValue);
    await portfolio.save();

    let position = await Position.findOne({
      portfolioId: portfolio._id,
      symbol: normalizedSymbol,
    });

    if (!position) {
      position = await Position.create({
        portfolioId: portfolio._id,
        symbol: normalizedSymbol,
        quantity: roundedQty,
        avgBuyPrice: executionPrice,
      });
    } else {
      const prevQty = Number(position.quantity);
      const prevCost = prevQty * Number(position.avgBuyPrice);
      const newQty = roundQty(prevQty + roundedQty);
      const newAvg = roundMoney((prevCost + totalValue) / newQty);

      position.quantity = newQty;
      position.avgBuyPrice = newAvg;
      await position.save();
    }

    const order = await Order.create({
      userId,
      portfolioId: portfolio._id,
      symbol: normalizedSymbol,
      market: portfolio.market,
      mode: 'PAPER',
      side: 'BUY',
      type: normalizedType,
      quantity: roundedQty,
      price: normalizedType === 'MARKET' ? null : executionPrice,
      filledPrice: executionPrice,
      status: 'FILLED',
    });

    return { order, portfolio, position };
  }

  // SELL flow
  const position = await Position.findOne({
    portfolioId: portfolio._id,
    symbol: normalizedSymbol,
  });

  if (!position || Number(position.quantity) < roundedQty) {
    const availableQty = position ? Number(position.quantity) : 0;
    const err = new Error(
      `Insufficient ${normalizedSymbol} position: trying to sell ${roundedQty}, available ${availableQty}`
    );
    err.statusCode = 400;
    throw err;
  }

  const remainingQty = roundQty(Number(position.quantity) - roundedQty);
  portfolio.cashBalance = roundMoney(portfolio.cashBalance + totalValue);
  await portfolio.save();

  let updatedPosition = null;
  if (remainingQty === 0) {
    await Position.deleteOne({ _id: position._id });
  } else {
    position.quantity = remainingQty;
    await position.save();
    updatedPosition = position;
  }

  const order = await Order.create({
    userId,
    portfolioId: portfolio._id,
    symbol: normalizedSymbol,
    market: portfolio.market,
    mode: 'PAPER',
    side: 'SELL',
    type: normalizedType,
    quantity: roundedQty,
    price: normalizedType === 'MARKET' ? null : executionPrice,
    filledPrice: executionPrice,
    status: 'FILLED',
  });

  return { order, portfolio, position: updatedPosition };
}

async function getUserPortfoliosWithPositions(userId) {
  const portfolios = await Portfolio.find({ userId }).lean();
  const portfolioIds = portfolios.map((p) => p._id);
  const positions = await Position.find({ portfolioId: { $in: portfolioIds } }).lean();

  const portfolioMarketMap = new Map(
    portfolios.map((p) => [String(p._id), p.market])
  );

  const uniqueQuoteKeys = [];
  const seenKeys = new Set();
  for (const pos of positions) {
    const pMarket = portfolioMarketMap.get(String(pos.portfolioId)) || 'US';
    const key = `${pMarket}:${pos.symbol}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueQuoteKeys.push({ key, symbol: pos.symbol, market: pMarket });
    }
  }

  const quoteMap = new Map();
  await Promise.all(
    uniqueQuoteKeys.map(async ({ key, symbol, market }) => {
      try {
        const q = await getRealQuote(symbol, market);
        quoteMap.set(key, q);
      } catch {
        // Skip failed quote lookup; fallback below handles missing entry
      }
    })
  );

  const positionsByPortfolio = positions.reduce((acc, pos) => {
    const key = String(pos.portfolioId);
    if (!acc[key]) acc[key] = [];

    const pMarket = portfolioMarketMap.get(key) || 'US';
    const quote = quoteMap.get(`${pMarket}:${pos.symbol}`) || { price: Number(pos.avgBuyPrice) || 0 };
    const marketValue = roundMoney(Number(pos.quantity) * quote.price);
    const costBasis = roundMoney(Number(pos.quantity) * Number(pos.avgBuyPrice));
    const unrealizedPnl = roundMoney(marketValue - costBasis);

    acc[key].push({
      ...pos,
      currentPrice: quote.price,
      marketValue,
      unrealizedPnl,
    });
    return acc;
  }, {});

  return portfolios.map((p) => {
    const pPositions = positionsByPortfolio[String(p._id)] || [];
    const positionsValue = roundMoney(
      pPositions.reduce((sum, item) => sum + item.marketValue, 0)
    );
    const totalEquity = roundMoney(Number(p.cashBalance) + positionsValue);

    return {
      ...p,
      positions: pPositions,
      positionsValue,
      totalEquity,
    };
  });
}

async function getUserOrders(userId, portfolioId) {
  const filter = { userId };
  if (portfolioId) {
    filter.portfolioId = portfolioId;
  }
  return Order.find(filter).sort({ createdAt: -1 }).lean();
}

module.exports = {
  executePaperOrder,
  getUserPortfoliosWithPositions,
  getUserOrders,
};