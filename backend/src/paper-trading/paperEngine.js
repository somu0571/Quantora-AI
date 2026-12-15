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

function normalizeOptionalPrice(value, fieldName) {
  if (value === undefined || value === null || value === '') return null;
  const parsed = Number(value);
  if (Number.isNaN(parsed)) return null;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    const err = new Error(`${fieldName} must be a positive number`);
    err.statusCode = 400;
    throw err;
  }
  return parsed;
}

function normalizeSetupTag(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const setupTag = String(value).trim();
  if (setupTag.length > 100) {
    const err = new Error('setupTag must be 100 characters or fewer');
    err.statusCode = 400;
    throw err;
  }
  return setupTag;
}

function getBracketExitReason(position, price) {
  const currentPrice = Number(price);
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) return null;
  const isShort = Number(position.quantity) < 0
    || String(position.side || '').toUpperCase() === 'SHORT';
  if (isShort) {
    if (position.stopLoss != null && currentPrice >= Number(position.stopLoss)) return 'SL_HIT';
    if (position.target != null && currentPrice <= Number(position.target)) return 'TARGET_HIT';
    return null;
  }
  if (position.stopLoss != null && currentPrice <= Number(position.stopLoss)) return 'SL_HIT';
  if (position.target != null && currentPrice >= Number(position.target)) return 'TARGET_HIT';
  return null;
}

function summarizeSetupTagPerformance(orders) {
  const statsByTag = new Map();
  for (const order of orders) {
    const setupTag = String(order.setupTag || '').trim();
    if (order.realizedPnl === null || order.realizedPnl === undefined) continue;
    const realizedPnl = Number(order.realizedPnl);
    if (!setupTag || !Number.isFinite(realizedPnl)) continue;

    const stats = statsByTag.get(setupTag) || {
      setupTag,
      trades: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      realizedPnl: 0,
    };
    stats.trades += 1;
    stats.realizedPnl += realizedPnl;
    if (realizedPnl > 0) stats.wins += 1;
    else if (realizedPnl < 0) stats.losses += 1;
    else stats.breakeven += 1;
    statsByTag.set(setupTag, stats);
  }

  return Array.from(statsByTag.values())
    .map((stats) => ({
      ...stats,
      winRate: stats.trades ? Number(((stats.wins / stats.trades) * 100).toFixed(2)) : 0,
      realizedPnl: roundMoney(stats.realizedPnl),
    }))
    .sort((a, b) => b.trades - a.trades || a.setupTag.localeCompare(b.setupTag));
}

async function executePaperOrder({
  userId,
  portfolioId,
  symbol,
  market,
  side,
  type = 'MARKET',
  quantity,
  price,
  stopLoss,
  target,
  setupTag,
  allowShort = false,
}) {
  const normalizedSide = String(side || '').toUpperCase().trim();
  const normalizedType = String(type || 'MARKET').toUpperCase().trim();
  const normalizedSymbol = String(symbol || '').toUpperCase().trim();
  const requestedMarket = market == null || market === ''
    ? null
    : String(market).toUpperCase().trim();
  const qty = Number(quantity);
  const requestedStopLoss = normalizeOptionalPrice(stopLoss, 'stopLoss');
  const requestedTarget = normalizeOptionalPrice(target, 'target');
  const requestedSetupTag = normalizeSetupTag(setupTag);

  if (typeof allowShort !== 'boolean') {
    const err = new Error('allowShort must be a boolean');
    err.statusCode = 400;
    throw err;
  }
  if (allowShort) {
    const err = new Error('Short selling is not supported by paper trading; allowShort must be false');
    err.statusCode = 400;
    throw err;
  }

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

  if (requestedMarket && !['IN', 'US'].includes(requestedMarket)) {
    const err = new Error('Market must be IN or US');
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
  if (requestedMarket && requestedMarket !== portfolio.market) {
    const err = new Error(`Order market ${requestedMarket} does not match portfolio market ${portfolio.market}`);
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

  const roundedQty = roundQty(qty);
  if (roundedQty <= 0) {
    const err = new Error('Quantity must be greater than zero after precision rounding');
    err.statusCode = 400;
    throw err;
  }
  const totalValue = roundMoney(executionPrice * roundedQty);

  if (normalizedSide === 'BUY') {
    if (portfolio.cashBalance < totalValue) {
      const err = new Error(
        `Insufficient cash balance: need ${totalValue} ${portfolio.currency}, available ${portfolio.cashBalance} ${portfolio.currency}`
      );
      err.statusCode = 400;
      throw err;
    }

    let position = await Position.findOne({
      portfolioId: portfolio._id,
      symbol: normalizedSymbol,
    });

    if (position && Number(position.quantity) < 0) {
      const shortQuantity = Math.abs(Number(position.quantity));
      if (roundedQty > shortQuantity) {
        const err = new Error(
          `BUY quantity exceeds the open short position: trying to cover ${roundedQty} ${normalizedSymbol}, available ${shortQuantity}`
        );
        err.statusCode = 400;
        throw err;
      }

      const updatedPosition = await Position.findOneAndUpdate(
        {
          _id: position._id,
          quantity: { $lte: -roundedQty },
          exitInProgress: { $ne: true },
        },
        { $inc: { quantity: roundedQty } },
        { new: true }
      );
      if (!updatedPosition) {
        const err = new Error('Position changed before the BUY could cover the short');
        err.statusCode = 409;
        throw err;
      }

      const remainingQty = roundQty(Number(updatedPosition.quantity));
      let openPosition = updatedPosition;
      if (remainingQty >= 0) {
        await Position.deleteOne({ _id: updatedPosition._id, quantity: { $gte: 0 } });
        openPosition = null;
      }

      const updatedPortfolio = await Portfolio.findOneAndUpdate(
        { _id: portfolio._id },
        { $inc: { cashBalance: -totalValue } },
        { new: true }
      );
      const closedAt = new Date();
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
        stopLoss: position.stopLoss,
        target: position.target,
        setupTag: position.setupTag ?? requestedSetupTag ?? 'Manual',
        realizedPnl: roundMoney((Number(position.avgBuyPrice) - executionPrice) * roundedQty),
        closedQty: roundedQty,
        avgPrice: Number(position.avgBuyPrice),
        exitPrice: executionPrice,
        closedAt,
        status: 'FILLED',
      });

      return { order, portfolio: updatedPortfolio, position: openPosition };
    }

    const newQuantity = roundQty((position ? Number(position.quantity) : 0) + roundedQty);
    const newAveragePrice = position
      ? roundMoney(
          (Number(position.quantity) * Number(position.avgBuyPrice) + totalValue) / newQuantity
        )
      : executionPrice;
    const bracketSpread = Math.min(
      Math.max(newAveragePrice * 0.004, 0.01),
      newAveragePrice * 0.5
    );
    const defaultStopLoss = Number((newAveragePrice - bracketSpread).toFixed(8));
    const defaultTarget = Number((newAveragePrice + bracketSpread * 1.5).toFixed(8));
    const effectiveStopLoss = requestedStopLoss
      ?? position?.stopLoss
      ?? defaultStopLoss;
    const effectiveTarget = requestedTarget
      ?? position?.target
      ?? defaultTarget;
    const effectiveSetupTag = requestedSetupTag ?? position?.setupTag ?? 'Manual';

    if (position && position.setupTag && requestedSetupTag && position.setupTag !== requestedSetupTag) {
      const err = new Error(
        'A different setupTag cannot be assigned while adding to an existing position; close it first'
      );
      err.statusCode = 400;
      throw err;
    }

    if (effectiveStopLoss !== null && effectiveStopLoss >= newAveragePrice) {
      const err = new Error('stopLoss must be below the position average buy price');
      err.statusCode = 400;
      throw err;
    }
    if (effectiveTarget !== null && effectiveTarget <= newAveragePrice) {
      const err = new Error('target must be above the position average buy price');
      err.statusCode = 400;
      throw err;
    }

    if (!position) {
      position = await Position.create({
        portfolioId: portfolio._id,
        symbol: normalizedSymbol,
        quantity: newQuantity,
        avgBuyPrice: newAveragePrice,
        stopLoss: effectiveStopLoss,
        target: effectiveTarget,
        setupTag: effectiveSetupTag,
      });
    } else {
      position = await Position.findOneAndUpdate(
        { _id: position._id, exitInProgress: { $ne: true } },
        {
          $set: {
            quantity: newQuantity,
            avgBuyPrice: newAveragePrice,
            stopLoss: effectiveStopLoss,
            target: effectiveTarget,
            setupTag: effectiveSetupTag,
          },
        },
        { new: true }
      );
      if (!position) {
        const err = new Error('Position is currently exiting; try again after it closes');
        err.statusCode = 409;
        throw err;
      }
    }

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { _id: portfolio._id },
      { $inc: { cashBalance: -totalValue } },
      { new: true }
    );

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
      stopLoss: effectiveStopLoss,
      target: effectiveTarget,
      setupTag: effectiveSetupTag,
      status: 'FILLED',
    });

    return { order, portfolio: updatedPortfolio, position };
  }

  // SELL flow
  const position = await Position.findOne({
    portfolioId: portfolio._id,
    symbol: normalizedSymbol,
  });

  if (!position || Number(position.quantity) < roundedQty) {
    const availableQty = position ? Number(position.quantity) : 0;
    const err = new Error(
      `Short selling is not supported. SELL orders must be covered by an existing long position; trying to sell ${roundedQty} ${normalizedSymbol}, available ${availableQty}`
    );
    err.statusCode = 400;
    throw err;
  }

  if (position.exitInProgress) {
    const err = new Error('Position is currently exiting; try again after it closes');
    err.statusCode = 409;
    throw err;
  }

  const updatedPosition = await Position.findOneAndUpdate(
    {
      _id: position._id,
      quantity: { $gte: roundedQty },
      exitInProgress: { $ne: true },
    },
    { $inc: { quantity: -roundedQty } },
    { new: true }
  );
  if (!updatedPosition) {
    const err = new Error(
      'Position changed before the SELL could be filled; short selling is not supported'
    );
    err.statusCode = 400;
    throw err;
  }

  const remainingQty = roundQty(Number(updatedPosition.quantity));
  let openPosition = updatedPosition;
  if (remainingQty <= 0) {
    await Position.deleteOne({ _id: updatedPosition._id, quantity: { $lte: 0 } });
    openPosition = null;
  }

  const updatedPortfolio = await Portfolio.findOneAndUpdate(
    { _id: portfolio._id },
    { $inc: { cashBalance: totalValue } },
    { new: true }
  );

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
    stopLoss: position.stopLoss ?? requestedStopLoss,
    target: position.target ?? requestedTarget,
    setupTag: position.setupTag ?? requestedSetupTag ?? 'Manual',
    realizedPnl: roundMoney((executionPrice - Number(position.avgBuyPrice)) * roundedQty),
    closedQty: roundedQty,
    avgPrice: Number(position.avgBuyPrice),
    exitPrice: executionPrice,
    closedAt: new Date(),
    status: 'FILLED',
  });

  return { order, portfolio: updatedPortfolio, position: openPosition };
}

async function getBracketWatchlist() {
  const positions = await Position.find({
    quantity: { $ne: 0 },
    $or: [{ stopLoss: { $ne: null } }, { target: { $ne: null } }],
  })
    .select('portfolioId symbol')
    .lean();
  if (positions.length === 0) return { IN: [], US: [] };

  const portfolios = await Portfolio.find({
    _id: { $in: positions.map((position) => position.portfolioId) },
    mode: 'PAPER',
  })
    .select('_id market')
    .lean();
  const marketByPortfolio = new Map(
    portfolios.map((portfolio) => [String(portfolio._id), portfolio.market])
  );
  const symbols = { IN: new Set(), US: new Set() };
  for (const position of positions) {
    const market = marketByPortfolio.get(String(position.portfolioId));
    if (market) symbols[market].add(position.symbol);
  }
  return { IN: Array.from(symbols.IN), US: Array.from(symbols.US) };
}

async function closePositionForBracket(position, price, exitReason) {
  const claimed = await Position.findOneAndUpdate(
    {
      _id: position._id,
      quantity: { $ne: 0 },
      exitInProgress: { $ne: true },
    },
    { $set: { exitInProgress: true, exitLockAt: new Date() } },
    { new: true }
  );
  if (!claimed) return null;

  if (getBracketExitReason(claimed, price) !== exitReason) {
    await Position.updateOne(
      { _id: claimed._id, exitInProgress: true },
      { $set: { exitInProgress: false, exitLockAt: null } }
    );
    return null;
  }

  let orderCreated = false;
  try {
    const portfolio = await Portfolio.findById(claimed.portfolioId);
    if (!portfolio) throw new Error('Portfolio not found for bracket exit');
    if (portfolio.mode !== 'PAPER') {
      throw new Error('Bracket exits are only supported for PAPER portfolios');
    }

    const quantity = Math.abs(roundQty(Number(claimed.quantity)));
    const isShort = Number(claimed.quantity) < 0
      || String(claimed.side || '').toUpperCase() === 'SHORT';
    const proceeds = roundMoney(Number(price) * quantity);
    const realizedPnl = roundMoney(isShort
      ? (Number(claimed.avgBuyPrice) - Number(price)) * quantity
      : (Number(price) - Number(claimed.avgBuyPrice)) * quantity);
    const closedAt = new Date();
    const order = await Order.create({
      userId: portfolio.userId,
      portfolioId: portfolio._id,
      symbol: claimed.symbol,
      market: portfolio.market,
      mode: 'PAPER',
      side: isShort ? 'BUY' : 'SELL',
      type: 'MARKET',
      quantity,
      filledPrice: Number(price),
      stopLoss: claimed.stopLoss,
      target: claimed.target,
      setupTag: claimed.setupTag,
      realizedPnl,
      closedQty: quantity,
      avgPrice: Number(claimed.avgBuyPrice),
      exitPrice: Number(price),
      closedAt,
      exitReason,
      bracketPositionId: claimed._id,
      status: 'FILLED',
    });
    orderCreated = true;

    const updatedPortfolio = await Portfolio.findOneAndUpdate(
      { _id: portfolio._id },
      { $inc: { cashBalance: isShort ? -proceeds : proceeds } },
      { new: true }
    );
    if (!updatedPortfolio) throw new Error('Portfolio not found for bracket exit');
    await Position.deleteOne({ _id: claimed._id, exitInProgress: true });
    return { order, portfolio: updatedPortfolio, position: null };
  } catch (err) {
    if (!orderCreated) {
      await Position.updateOne(
        { _id: claimed._id, exitInProgress: true },
        { $set: { exitInProgress: false, exitLockAt: null } }
      );
    }
    throw err;
  }
}

async function handleMarketTicks(quotesByMarket = {}) {
  const prices = new Map();
  for (const market of ['IN', 'US']) {
    for (const quote of quotesByMarket[market] || []) {
      const price = Number(quote.price);
      if (
        quote.source === 'yahoo-finance' &&
        Number.isFinite(price) &&
        price > 0 &&
        quote.symbol
      ) {
        prices.set(`${market}:${String(quote.symbol).toUpperCase()}`, price);
      }
    }
  }

  if (prices.size === 0) return;
  const positions = await Position.find({
    quantity: { $ne: 0 },
    $or: [{ stopLoss: { $ne: null } }, { target: { $ne: null } }],
  }).lean();
  const portfolios = await Portfolio.find({
    _id: { $in: positions.map((position) => position.portfolioId) },
    mode: 'PAPER',
  })
    .select('_id market')
    .lean();
  const portfolioMarkets = new Map(
    portfolios.map((portfolio) => [String(portfolio._id), portfolio.market])
  );

  await Promise.all(
    positions.map(async (position) => {
      const market = portfolioMarkets.get(String(position.portfolioId));
      const price = prices.get(`${market}:${position.symbol}`);
      const exitReason = getBracketExitReason(position, price);
      if (!exitReason) return;
      try {
        await closePositionForBracket(position, price, exitReason);
      } catch (err) {
        console.error(`Bracket exit failed for ${position.symbol}:`, err.message);
      }
    })
  );
}

async function getUserPortfoliosWithPositions(userId) {
  const portfolios = await Portfolio.find({ userId }).lean();
  const portfolioIds = portfolios.map((p) => p._id);
  const positions = await Position.find({ portfolioId: { $in: portfolioIds } })
    .select('-exitInProgress -exitLockAt')
    .lean();
  const realizedTotals = portfolioIds.length
    ? await Order.aggregate([
        {
          $match: {
            portfolioId: { $in: portfolioIds },
            status: 'FILLED',
            realizedPnl: { $ne: null },
          },
        },
        {
          $group: {
            _id: '$portfolioId',
            realizedPnl: { $sum: '$realizedPnl' },
          },
        },
      ])
    : [];
  const realizedByPortfolio = new Map(
    realizedTotals.map((item) => [String(item._id), Number(item.realizedPnl) || 0])
  );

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
    const quote = quoteMap.get(`${pMarket}:${pos.symbol}`);
    const quotePrice = Number(quote?.price);
    const livePriceAvailable = Boolean(
      quote
      && Number.isFinite(quotePrice)
      && quotePrice > 0
      && quote.source !== 'yahoo-fallback'
    );
    const averagePrice = Number(pos.avgPrice ?? pos.avgBuyPrice) || 0;
    const storedPrice = Number(pos.ltp) > 0
      ? Number(pos.ltp)
      : Number(pos.currentPrice) > 0 ? Number(pos.currentPrice) : averagePrice;
    const currentPrice = livePriceAvailable ? quotePrice : storedPrice;
    const quantity = Number(pos.quantity) || 0;
    const isShort = quantity < 0 || String(pos.side || '').toUpperCase() === 'SHORT';
    const signedQuantity = isShort ? -Math.abs(quantity) : quantity;
    const marketValue = roundMoney(signedQuantity * currentPrice);
    const unrealizedPnl = roundMoney(isShort
      ? (averagePrice - currentPrice) * Math.abs(quantity)
      : (currentPrice - averagePrice) * quantity);

    acc[key].push({
      ...pos,
      currentPrice,
      livePriceAvailable,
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
    const realizedPnl = roundMoney(realizedByPortfolio.get(String(p._id)) || 0);
    const unrealizedPnl = roundMoney(
      pPositions.reduce((sum, item) => sum + Number(item.unrealizedPnl || 0), 0)
    );
    const totalPnl = roundMoney(realizedPnl + unrealizedPnl);
    const startingCapital = Number(p.startingCapital) > 0
      ? Number(p.startingCapital)
      : p.market === 'IN' ? 1000000 : 100000;

    return {
      ...p,
      positions: pPositions,
      positionsValue,
      totalEquity,
      startingCapital,
      realizedPnl,
      unrealizedPnl,
      totalPnl,
      totalPnlPercent: roundMoney((totalPnl / startingCapital) * 100),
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

async function getSetupTagPerformance(userId, portfolioId) {
  const filter = { userId };
  if (portfolioId) {
    const portfolio = await Portfolio.findOne({ _id: portfolioId, userId }).select('_id').lean();
    if (!portfolio) {
      const err = new Error('Portfolio not found for this user');
      err.statusCode = 404;
      throw err;
    }
    filter.portfolioId = portfolio._id;
  }

  const orders = await Order.find({
    ...filter,
    mode: 'PAPER',
    status: 'FILLED',
    setupTag: { $nin: [null, ''] },
    realizedPnl: { $ne: null },
  })
    .select('setupTag realizedPnl')
    .lean();
  return summarizeSetupTagPerformance(orders);
}

module.exports = {
  executePaperOrder,
  getUserPortfoliosWithPositions,
  getUserOrders,
  getBracketWatchlist,
  handleMarketTicks,
  getSetupTagPerformance,
  getBracketExitReason,
  summarizeSetupTagPerformance,
};