const http = require('http');
const app = require('./app');
const connectDB = require('./config/db');
const paperEngine = require('./paper-trading/paperEngine');
const { attachMarketWebSocket } = require('./ws/marketSocket');

let marketService = null;
try {
  marketService = require('./services/marketData.service');
} catch {
  marketService = null;
}

const PORT = process.env.PORT || 4000;

if (process.env.VERCEL) {
  module.exports = app;
} else {
  const server = http.createServer(app);
  attachMarketWebSocket(server, marketService, paperEngine);

  connectDB()
    .then(() => {
      server.listen(PORT, () => {
        console.log(`Quantora AI backend running on http://localhost:${PORT}`);
        console.log(`WebSocket market feed listening on ws://localhost:${PORT}/ws/market`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err.message);
      process.exit(1);
    });
}
