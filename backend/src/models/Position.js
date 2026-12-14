const mongoose = require('mongoose');

const positionSchema = new mongoose.Schema(
  {
    portfolioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Portfolio', required: true, index: true },
    symbol: { type: String, required: true, uppercase: true, trim: true },
    quantity: { type: Number, required: true, default: 0 },
    avgBuyPrice: { type: Number, required: true, default: 0 },
  },
  { timestamps: true }
);

positionSchema.index({ portfolioId: 1, symbol: 1 }, { unique: true });

module.exports = mongoose.model('Position', positionSchema);