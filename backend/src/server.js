const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const connectDB = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const marketRoutes = require('./routes/market.routes');
const paperTradingRoutes = require('./routes/paperTrading.routes');
const { attachMarketWebSocket } = require('./ws/marketSocket');

// Adjust this import if your simulated market service file has a different name/path
let marketService = null;
try {
  marketService = require('./services/market.service');
} catch {
  marketService = null;
}

const app = express();

const allowedOrigins = [
  process.env.FRONTEND_URL,
  'http://localhost:5173',
  'http://localhost:3000',
].filter(Boolean);

app.use(helmet());
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
  })
);
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok', app: 'Quantora AI', db: 'mongodb' });
});

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/market', marketRoutes);
app.use('/api/v1/paper', paperTradingRoutes);

app.use((err, req, res, next) => {
  const status = err.statusCode || 500;
  res.status(status).json({
    error: err.message || 'Internal server error',
  });
});

const PORT = process.env.PORT || 4000;
const server = http.createServer(app);

attachMarketWebSocket(server, marketService);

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
