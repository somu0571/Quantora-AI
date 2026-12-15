const test = require('node:test');
const assert = require('node:assert/strict');
const Portfolio = require('../src/models/Portfolio');
const Position = require('../src/models/Position');
const Order = require('../src/models/Order');
const marketDataService = require('../src/services/marketData.service');
const originalGetRealQuote = marketDataService.getRealQuote;
marketDataService.getRealQuote = async () => ({ price: 100, source: 'yahoo-finance' });
const {
  executePaperOrder,
  getUserPortfoliosWithPositions,
  getBracketExitReason,
  summarizeSetupTagPerformance,
} = require('../src/paper-trading/paperEngine');
marketDataService.getRealQuote = originalGetRealQuote;

test('bracket exits use direction-aware thresholds and prioritize stop loss', () => {
  assert.equal(getBracketExitReason({ stopLoss: 90, target: 110 }, 90), 'SL_HIT');
  assert.equal(getBracketExitReason({ stopLoss: 90, target: 110 }, 110), 'TARGET_HIT');
  assert.equal(getBracketExitReason({ stopLoss: 110, target: 110 }, 110), 'SL_HIT');
  assert.equal(getBracketExitReason({ stopLoss: 90, target: 110 }, 100), null);
  assert.equal(getBracketExitReason({ stopLoss: 90 }, 0), null);
  assert.equal(getBracketExitReason({ quantity: -2, stopLoss: 110, target: 90 }, 110), 'SL_HIT');
  assert.equal(getBracketExitReason({ quantity: -2, stopLoss: 110, target: 90 }, 90), 'TARGET_HIT');
  assert.equal(getBracketExitReason({ quantity: -2, stopLoss: 110, target: 90 }, 100), null);
});

test('setup-tag statistics aggregate realized close PnL and calculate win rate', () => {
  assert.deepEqual(
    summarizeSetupTagPerformance([
      { setupTag: 'breakout', realizedPnl: 12.5 },
      { setupTag: 'breakout', realizedPnl: -2.5 },
      { setupTag: 'breakout', realizedPnl: 0 },
      { setupTag: 'momentum', realizedPnl: 10 },
      { setupTag: null, realizedPnl: 100 },
      { setupTag: 'missing-pnl', realizedPnl: null },
    ]),
    [
      {
        setupTag: 'breakout',
        trades: 3,
        wins: 1,
        losses: 1,
        breakeven: 1,
        realizedPnl: 10,
        winRate: 33.33,
      },
      {
        setupTag: 'momentum',
        trades: 1,
        wins: 1,
        losses: 0,
        breakeven: 0,
        realizedPnl: 10,
        winRate: 100,
      },
    ]
  );
});

test('paper orders explicitly reject enabling short selling', async () => {
  await assert.rejects(
    executePaperOrder({ allowShort: true }),
    (err) => err.statusCode === 400 && /Short selling is not supported/.test(err.message)
  );
});

test('paper SELL accepts optional bracket and setup metadata while inheriting entry metadata', async (t) => {
  const methods = [
    [Portfolio, 'findOne'],
    [Portfolio, 'findOneAndUpdate'],
    [Position, 'findOne'],
    [Position, 'findOneAndUpdate'],
    [Position, 'deleteOne'],
    [Order, 'create'],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  t.after(() => methods.forEach(([model, method], index) => {
    model[method] = originals[index];
  }));

  const position = {
    _id: 'position-1',
    quantity: 10,
    avgBuyPrice: 90,
    stopLoss: 80,
    target: 120,
    setupTag: 'AI Signal',
    exitInProgress: false,
  };
  Portfolio.findOne = async () => ({
    _id: 'portfolio-1',
    userId: 'user-1',
    market: 'IN',
    mode: 'PAPER',
  });
  let cashAdjustment = 0;
  Portfolio.findOneAndUpdate = async (_filter, update) => {
    cashAdjustment = update.$inc.cashBalance;
    return { cashBalance: 1000 };
  };
  Position.findOne = async () => position;
  Position.findOneAndUpdate = async () => ({ ...position, quantity: 5 });
  Position.deleteOne = async () => ({ deletedCount: 0 });
  Order.create = async (order) => order;

  const result = await executePaperOrder({
    userId: 'user-1',
    portfolioId: 'portfolio-1',
    symbol: 'RELIANCE',
    side: 'SELL',
    quantity: 5,
    stopLoss: 75,
    target: 130,
    setupTag: 'AI Signal',
  });

  assert.equal(result.order.stopLoss, 80);
  assert.equal(result.order.target, 120);
  assert.equal(result.order.setupTag, 'AI Signal');
  assert.equal(result.order.realizedPnl, 50);
  assert.equal(result.order.closedQty, 5);
  assert.equal(result.order.avgPrice, 90);
  assert.equal(result.order.exitPrice, 100);
  assert.ok(result.order.closedAt instanceof Date);
  assert.equal(result.order.status, 'FILLED');
  assert.equal(cashAdjustment, 500);
  assert.equal(result.position.quantity, 5);
});

test('paper BUY covers an existing short and persists its realized close details', async (t) => {
  const methods = [
    [Portfolio, 'findOne'],
    [Portfolio, 'findOneAndUpdate'],
    [Position, 'findOne'],
    [Position, 'findOneAndUpdate'],
    [Position, 'deleteOne'],
    [Order, 'create'],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  t.after(() => methods.forEach(([model, method], index) => {
    model[method] = originals[index];
  }));
  const position = {
    _id: 'short-position-1',
    quantity: -4,
    avgBuyPrice: 110,
    stopLoss: 120,
    target: 90,
    setupTag: 'AI Signal',
    exitInProgress: false,
  };
  Portfolio.findOne = async () => ({
    _id: 'portfolio-1',
    userId: 'user-1',
    market: 'US',
    currency: 'USD',
    mode: 'PAPER',
    cashBalance: 1000,
  });
  let cashAdjustment = 0;
  Portfolio.findOneAndUpdate = async (_filter, update) => {
    cashAdjustment = update.$inc.cashBalance;
    return { cashBalance: 600 };
  };
  Position.findOne = async () => position;
  Position.findOneAndUpdate = async () => ({ ...position, quantity: 0 });
  Position.deleteOne = async () => ({ deletedCount: 1 });
  Order.create = async (order) => order;

  const result = await executePaperOrder({
    userId: 'user-1',
    portfolioId: 'portfolio-1',
    symbol: 'AAPL',
    market: 'US',
    side: 'BUY',
    quantity: 4,
  });

  assert.equal(result.order.side, 'BUY');
  assert.equal(result.order.realizedPnl, 40);
  assert.equal(result.order.closedQty, 4);
  assert.equal(result.order.avgPrice, 110);
  assert.equal(result.order.exitPrice, 100);
  assert.equal(result.order.setupTag, 'AI Signal');
  assert.equal(result.position, null);
  assert.equal(cashAdjustment, -400);
});

test('short bracket exits buy to cover and debit cash at the exit price', async (t) => {
  const methods = [
    [Portfolio, 'find'],
    [Portfolio, 'findById'],
    [Portfolio, 'findOneAndUpdate'],
    [Position, 'find'],
    [Position, 'findOneAndUpdate'],
    [Position, 'deleteOne'],
    [Order, 'create'],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  t.after(() => methods.forEach(([model, method], index) => {
    model[method] = originals[index];
  }));
  const position = {
    _id: 'short-position-1',
    portfolioId: 'portfolio-1',
    symbol: 'AAPL',
    quantity: -2,
    avgBuyPrice: 100,
    stopLoss: 110,
    target: 90,
    setupTag: 'Manual',
    exitInProgress: false,
  };
  Position.find = () => ({ lean: async () => [position] });
  Position.findOneAndUpdate = async () => ({ ...position, exitInProgress: true });
  Position.deleteOne = async () => ({ deletedCount: 1 });
  Portfolio.find = () => ({
    select: () => ({ lean: async () => [{ _id: 'portfolio-1', market: 'US' }] }),
  });
  Portfolio.findById = async () => ({
    _id: 'portfolio-1',
    userId: 'user-1',
    market: 'US',
    mode: 'PAPER',
  });
  let cashAdjustment = 0;
  Portfolio.findOneAndUpdate = async (_filter, update) => {
    cashAdjustment = update.$inc.cashBalance;
    return { cashBalance: 780 };
  };
  let bracketOrder;
  Order.create = async (order) => {
    bracketOrder = order;
    return order;
  };

  const { handleMarketTicks } = require('../src/paper-trading/paperEngine');
  await handleMarketTicks({
    US: [{ symbol: 'AAPL', price: 110, source: 'yahoo-finance' }],
  });

  assert.equal(cashAdjustment, -220);
  assert.equal(bracketOrder.side, 'BUY');
  assert.equal(bracketOrder.realizedPnl, -20);
  assert.equal(bracketOrder.closedQty, 2);
  assert.equal(bracketOrder.avgPrice, 100);
  assert.equal(bracketOrder.exitPrice, 110);
  assert.equal(bracketOrder.exitReason, 'SL_HIT');
});

test('manual paper BUY defaults blank brackets and tags to valid entry levels', async (t) => {
  const methods = [
    [Portfolio, 'findOne'],
    [Portfolio, 'findOneAndUpdate'],
    [Position, 'findOne'],
    [Position, 'create'],
    [Order, 'create'],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  t.after(() => methods.forEach(([model, method], index) => {
    model[method] = originals[index];
  }));
  Portfolio.findOne = async () => ({
    _id: 'portfolio-1',
    userId: 'user-1',
    market: 'IN',
    currency: 'INR',
    mode: 'PAPER',
    cashBalance: 100000,
  });
  Portfolio.findOneAndUpdate = async () => ({ cashBalance: 99000 });
  Position.findOne = async () => null;
  Position.create = async (position) => position;
  Order.create = async (order) => order;

  const result = await executePaperOrder({
    userId: 'user-1',
    portfolioId: 'portfolio-1',
    symbol: 'RELIANCE',
    market: 'IN',
    side: 'BUY',
    quantity: 10,
    stopLoss: Number.NaN,
    target: 'NaN',
    setupTag: '',
  });

  assert.ok(result.order.stopLoss > 0);
  assert.ok(result.order.stopLoss < result.order.filledPrice);
  assert.ok(result.order.target > result.order.filledPrice);
  assert.equal(result.order.setupTag, 'Manual');
});

test('portfolio snapshots include realized, signed unrealized, and total PnL', async (t) => {
  const methods = [
    [Portfolio, 'find'],
    [Position, 'find'],
    [Order, 'aggregate'],
  ];
  const originals = methods.map(([model, method]) => model[method]);
  t.after(() => methods.forEach(([model, method], index) => {
    model[method] = originals[index];
  }));
  const portfolios = [
    { _id: 'in-portfolio', market: 'IN', cashBalance: 900000, startingCapital: 1000000 },
    { _id: 'us-portfolio', market: 'US', cashBalance: 100000, startingCapital: 100000 },
  ];
  const positions = [
    { _id: 'long', portfolioId: 'in-portfolio', symbol: 'RELIANCE', quantity: 2, avgBuyPrice: 90 },
    { _id: 'short', portfolioId: 'us-portfolio', symbol: 'AAPL', quantity: -3, avgBuyPrice: 110 },
    { _id: 'short-side', portfolioId: 'us-portfolio', symbol: 'NVDA', quantity: 3, side: 'SHORT', avgBuyPrice: 110 },
  ];
  Portfolio.find = () => ({ lean: async () => portfolios });
  Position.find = () => ({
    select: () => ({ lean: async () => positions }),
  });
  Order.aggregate = async (pipeline) => {
    assert.equal(pipeline[0].$match.side, undefined);
    return [{ _id: 'in-portfolio', realizedPnl: 100 }];
  };

  const result = await getUserPortfoliosWithPositions('user-1');
  const inPortfolio = result.find((portfolio) => portfolio.market === 'IN');
  const usPortfolio = result.find((portfolio) => portfolio.market === 'US');

  assert.equal(inPortfolio.realizedPnl, 100);
  assert.equal(inPortfolio.unrealizedPnl, 20);
  assert.equal(inPortfolio.positions[0].livePriceAvailable, true);
  assert.equal(inPortfolio.totalPnl, 120);
  assert.equal(inPortfolio.totalPnlPercent, 0.012);
  assert.equal(usPortfolio.realizedPnl, 0);
  assert.equal(usPortfolio.unrealizedPnl, 60);
  assert.equal(usPortfolio.totalPnl, 60);
});
