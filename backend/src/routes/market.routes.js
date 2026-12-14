const express = require('express');
const marketController = require('../controllers/market.controller');

const router = express.Router();

router.get('/quotes', marketController.index);
router.get('/quotes/:symbol', marketController.show);

module.exports = router;