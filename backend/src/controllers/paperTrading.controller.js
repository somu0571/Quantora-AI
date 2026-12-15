const paperEngine = require('../paper-trading/paperEngine');

async function getPortfolios(req, res, next) {
  try {
    const portfolios = await paperEngine.getUserPortfoliosWithPositions(req.user.userId);
    return res.status(200).json({ portfolios });
  } catch (err) {
    return next(err);
  }
}

async function placeOrder(req, res, next) {
  try {
    const {
      portfolioId,
      symbol,
      side,
      orderType,
      type,
      qty,
      quantity,
      market,
      price,
      stopLoss,
      target,
      setupTag,
      allowShort = false,
    } = req.body;
    const result = await paperEngine.executePaperOrder({
      userId: req.user.userId,
      portfolioId,
      symbol,
      market,
      side,
      type: orderType ?? type,
      quantity: qty ?? quantity,
      price,
      stopLoss,
      target,
      setupTag,
      allowShort,
    });
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listOrders(req, res, next) {
  try {
    const orders = await paperEngine.getUserOrders(req.user.userId, req.query.portfolioId);
    return res.status(200).json({ orders });
  } catch (err) {
    return next(err);
  }
}

async function getSetupTagStats(req, res, next) {
  try {
    const stats = await paperEngine.getSetupTagPerformance(
      req.user.userId,
      req.query.portfolioId
    );
    return res.status(200).json({ stats });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getPortfolios,
  placeOrder,
  listOrders,
  getSetupTagStats,
};