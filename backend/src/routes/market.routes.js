const express = require('express');
const marketController = require('../controllers/market.controller');

const router = express.Router();

router.get('/quotes', marketController.index);
router.get('/quotes/:symbol', marketController.show);
router.get('/history', marketController.history);
router.get('/company', marketController.company);
router.get('/search', marketController.search);

module.exports = router;
