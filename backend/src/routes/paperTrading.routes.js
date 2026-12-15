const express = require('express');
const paperController = require('../controllers/paperTrading.controller');
const { authenticate } = require('../middleware/auth.middleware');

const router = express.Router();

router.use(authenticate);

router.get('/portfolios', paperController.getPortfolios);
router.post('/orders', paperController.placeOrder);
router.get('/orders', paperController.listOrders);
router.get('/stats/setup-tags', paperController.getSetupTagStats);

module.exports = router;