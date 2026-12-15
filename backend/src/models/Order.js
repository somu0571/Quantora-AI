const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    portfolioId: { type: mongoose.Schema.Types.ObjectId, ref: 'Portfolio', required: true, index: true },
    brokerOrderId: { type: String, default: null },
    symbol: { type: String, required: true, uppercase: true, trim: true },
    market: { type: String, enum: ['IN', 'US'], required: true },
    mode: { type: String, enum: ['PAPER', 'LIVE'], required: true },
    side: { type: String, enum: ['BUY', 'SELL'], required: true },
    type: { type: String, enum: ['MARKET', 'LIMIT', 'STOP_LOSS'], required: true },
    quantity: { type: Number, required: true },
    price: { type: Number, default: null },
    filledPrice: { type: Number, default: null },
    stopLoss: { type: Number, default: null },
    target: { type: Number, default: null },
    setupTag: { type: String, trim: true, maxlength: 100, default: 'Manual' },
    realizedPnl: { type: Number, default: null },
    closedQty: { type: Number, default: null },
    avgPrice: { type: Number, default: null },
    exitPrice: { type: Number, default: null },
    closedAt: { type: Date, default: null },
    exitReason: { type: String, enum: ['SL_HIT', 'TARGET_HIT'], default: null },
    bracketPositionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Position' },
    status: {
      type: String,
      enum: ['PENDING', 'OPEN', 'FILLED', 'CANCELLED', 'REJECTED'],
      default: 'PENDING',
    },
  },
  { timestamps: true }
);

orderSchema.index({ bracketPositionId: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Order', orderSchema);