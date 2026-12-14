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
    const { portfolioId, symbol, side, type, quantity, price } = req.body;
    const result = await paperEngine.executePaperOrder({
      userId: req.user.userId,
      portfolioId,
      symbol,
      side,
      type,
      quantity,
      price,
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

module.exports = {
  getPortfolios,
  placeOrder,
  listOrders,
};