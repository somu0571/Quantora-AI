# Quantora AI

Quantora AI is a quantitative **paper-trading** workstation for NSE and US markets. It combines live market data, a Kite-inspired trading terminal, rule-based AI signals, portfolio tracking, and historical backtesting. It does not place real brokerage orders.

## Features

- NSE (`IN`, INR) and US (`US`, USD) paper portfolios with virtual starting capital.
- Marketwatch, interactive candlestick charts, order tickets, positions, and order history.
- Market-data updates and a WebSocket feed for the terminal.
- Quant signals using SMA, EMA, MACD, RSI, and ATR, with suggested brackets and position sizing.
- Watchlist screener, bracket exits, Auto-Trade guardrails, and portfolio health analysis.
- Strategy backtests and performance tracking by setup tag.

## Architecture

| Service | Stack | Default address | Purpose |
| --- | --- | --- | --- |
| `frontend/` | React, Vite, Lightweight Charts | `http://localhost:5173` | Trading terminal, portfolio, and AI Lab UI |
| `backend/` | Node.js, Express, MongoDB, WebSocket | `http://localhost:4000` | Authentication, paper orders, portfolios, and market data |
| `ai-service/` | Python, FastAPI | `http://127.0.0.1:8000` | Signal evaluation, backtesting, and portfolio analysis |

The backend fetches market data through Yahoo Finance. Internet access is required for current quotes and history; the app can use fallback data when quote providers are unavailable.

## Requirements

- Node.js 20.19 or newer (or 22.12 or newer) and npm
- Python 3.10 or newer
- MongoDB, local or hosted

## Run locally

Run each service in its own terminal from the repository root.

### 1. Configure and start the backend

Copy `backend/.env.example` to `backend/.env`, then set at least `MONGODB_URI` and a long, random `JWT_SECRET`. Keep `.env` files private.

```powershell
cd backend
Copy-Item .env.example .env
npm install
node src/server.js
```

The backend exposes a health check at `http://localhost:4000/health` and the market WebSocket at `ws://localhost:4000/ws/market`.

Optional backend environment variables support email OTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`) and Google sign-in (`GOOGLE_CLIENT_ID`). Set `FRONTEND_URL` to the frontend origin if it differs from `http://localhost:5173`.

### 2. Start the AI service

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

On macOS or Linux, activate the environment with `source .venv/bin/activate`. The service health check is at `http://127.0.0.1:8000/health`; interactive API documentation is at `http://127.0.0.1:8000/docs`.

### 3. Start the frontend

```powershell
cd frontend
npm install
npm run dev
```

Optional frontend settings can be placed in `frontend/.env`:

```dotenv
VITE_API_URL=http://localhost:4000/api/v1
VITE_WS_URL=ws://localhost:4000
VITE_AI_URL=http://127.0.0.1:8000
VITE_GOOGLE_CLIENT_ID=
```

The frontend defaults to these service URLs. For Google sign-in, `VITE_GOOGLE_CLIENT_ID` must match the backend `GOOGLE_CLIENT_ID`.

## Development checks

Run commands from the relevant service directory:

```powershell
# frontend/
npm run lint
npm run build

# backend/
npm test
```

## Disclaimer

Quantora AI is for software demonstration and paper-trading practice. Market data may be delayed, incomplete, or unavailable. Signals and backtests are informational and are not financial advice or a guarantee of future performance. Verify all results independently; no real trades are submitted by this application.

## License

This project is licensed under the MIT License. See [LICENSE](./LICENSE).
