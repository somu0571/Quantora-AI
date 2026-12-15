const mongoose = require('mongoose');

const portfolioSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true },
    market: { type: String, enum: ['IN', 'US'], required: true },
    mode: { type: String, enum: ['PAPER', 'LIVE'], default: 'PAPER' },
    currency: { type: String, enum: ['INR', 'USD'], required: true },
    cashBalance: { type: Number, required: true, default: 100000 },
    startingCapital: { type: Number, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Portfolio', portfolioSchema);