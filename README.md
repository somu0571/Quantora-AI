# Quantora AI

Quantora AI is a quantitative **paper-trading workstation** for India's NSE market and US equities. It brings a multi-pane trading terminal, market data, indicator-based signals, portfolio tracking, and strategy backtesting into one application.

> **Paper trading only.** This project does not connect to a brokerage or submit live orders. Market data can be delayed, incomplete, or unavailable. Signals and backtests are educational tools, not financial advice or a guarantee of results.

## Contents

- [Product overview](#product-overview)
- [Markets and paper portfolios](#markets-and-paper-portfolios)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Using the application](#using-the-application)
- [HTTP API and WebSocket](#http-api-and-websocket)
- [Development and tests](#development-and-tests)
- [Troubleshooting](#troubleshooting)
- [Repository layout](#repository-layout)
- [Security and data notes](#security-and-data-notes)
- [License](#license)

## Product overview

### Public landing page

The public `/` page introduces the workstation and includes:

- A live quote strip for RELIANCE, TCS, HDFCBANK, INFY, AAPL, and NVDA.
- An interactive mini-terminal preview for RELIANCE, INFY, NVDA, and AAPL, with timeframe selection, OHLC candles, LTP/target/stop lines, and a compact signal summary.
- Capability cards for the Kite-style workstation, fundamentals, signal engine, Auto-Trade, backtesting, and portfolio health; market/session metrics; and a footer call to action.
- Sign-in/account links that route authenticated users to the terminal when already signed in.

### Trading terminal

The protected `/terminal` page provides a three-pane workstation with an account and P&L strip:

- **Navigation and account strip:** switch `IN`/`US` markets, navigate Terminal/AI Lab/Portfolio, view feed status, account controls, available cash, used margin, equity, and realized/unrealized/total P&L.
- **Marketwatch:** search symbols, page through up to five watchlist pages, inspect quote changes, and use the selected-symbol BUY, SELL, or AI quick action.
- **Chart stage:** review Yahoo Finance OHLC candlesticks and volume; switch `1m`, `5m`, `15m`, `1h`, or `1d` intervals; use chart fit, live price, and AI target/stop/entry lines.
- **AI study bar:** inspect signal, confidence, regime, RSI, ATR, and suggested SL/target/quantity. Expand rationale and secondary indicators or view multi-timeframe confluence for `1m`, `5m`, `15m`, and `1h`.
- **Center tabs:** switch among Chart, AI Signal & MTF, and Risk & Sizing. Risk sizing shows entry, stop, target, estimated risk, reward/risk, and suggested quantity.
- **Right-pane tabs:** open the Order Ticket, AI Quant summary, or quick Screener. The ticket supports BUY/SELL selection, quantity/value, order type, directional bracket controls, risk presets, and submission feedback. Manual orders are tagged `Manual`; Auto-Trade orders are tagged `AI Signal`.
- **Activity dock:** switch among Positions, Orders, Screener, Fundamentals, and Auto-Trade Log. Position rows show live LTP/P&L and an Exit action; order rows show fill, bracket, setup, exit reason, and status.

The full Screener evaluates the active market's watchlist, supports All, BUY, SELL, RSI oversold (`RSI < 30`), overbought (`RSI > 70`), and high-volatility (`HIGH_VOL_CHOP` regime or ATR ratio at least 2%) filters, sortable columns, and one-click symbol selection. Results include price/change, RSI, regime, signal, and confidence. The right-pane screener offers a compact list view.

The command palette opens with `Ctrl+K` or `Cmd+K`. It can search symbols, switch markets, evaluate the active symbol, and toggle Auto-Trade. `Esc` closes the palette and expanded AI study popovers.

### Signals and automation

The FastAPI service builds shared features from OHLCV candles: 1/3/5/15-bar returns, SMA/EMA distances, MACD, volume-aware VWAP distance, RSI(14), ATR(14)/ATR%, rolling volatility, high-low range, and relative volume. Existing price-only requests remain supported; without volume the VWAP feature uses an unweighted close-price fallback.

The model ensemble reports XGBoost and LightGBM directional probabilities, an optional pretrained LSTM sequence prediction, Random Forest regime classification, and Isolation Forest anomaly detection. XGBoost, LightGBM, and Random Forest models are fit on the supplied rolling history for each evaluation; they are not persisted, globally trained models. LSTM runs only when PyTorch and a compatible checkpoint are configured. Otherwise the service exposes a sequence fallback. If any optional model cannot run or history is too short, a named safe fallback is returned. The ensemble keeps the existing `BUY`/`SELL`/`HOLD`, confidence, regime, rationale, bracket, and quantity fields and adds per-model results and a feature summary. These research signals are not a guarantee of prediction accuracy.

Multi-timeframe confluence runs the signal calculation on `1m`, `5m`, `15m`, and `1h` histories. The `Why` view exposes signal rationale and secondary indicators; the AI Signal & MTF pane gives those details more room.

Auto-Trade can scan the active symbol or watchlist and applies configured minimum confidence, cooldown, maximum positions, daily loss limit, and available-cash/quantity checks. When the active symbol has no actionable position-side signal, active-symbol scope falls back to scanning watchlist candidates. The optional **Skip on Anomaly** guardrail skips signals flagged by Isolation Forest (or its safe statistical fallback) and records the reason. Risk-sized quantity can use the signal's recommendation; otherwise the configured order quantity is bounded by cash. BUY entries receive directional stop/target defaults and the `AI Signal` setup tag. Each scan, skip, execution, and failure is recorded in Auto-Trade Log. Stop-loss/target brackets are evaluated by the backend when market ticks arrive. The paper engine does not support opening new short positions; existing signed short positions can be reduced or closed with BUY orders or directional bracket exits.

### Portfolio and AI Lab

- **`/portfolio`:** review the active market's cash, used margin, total equity, realized/unrealized/total P&L and return, wins/win rate, India/US portfolio cards, live position rows, and empty-state terminal links. Setup Tag Performance groups closed trades by tag. AI Portfolio Health Doctor reports diversification/concentration notes and rebalancing suggestions. The bounded Order Book can filter All/BUY/SELL.
- **`/ai-lab`:** inspect dependency, model-runtime, and LSTM checkpoint status; compare model signal/regime predictions across symbols or 40/80/120-bar lookbacks; run a historical SMA/RSI backtest and compare Current/Trend/Conservative parameter variants; inspect net return, trade count, win rate, drawdown, final equity, net P&L, and equity curve. Historical Replay steps or plays bars at `1x`, `5x`, or `20x`; a scrubber and OHLC readout allow inspection. An execution audit feed and setup-tag performance table provide additional context.
- **`/auth`:** register with email verification OTP, sign in with email/password, reset a password by OTP, or use Google sign-in when configured. Protected pages redirect unauthenticated users to sign-in; sign-out is available from the app navigation.

## Markets and paper portfolios

New accounts receive separate paper portfolios:

| Market code | Exchange focus | Currency | Default starting capital |
| --- | --- | --- | ---: |
| `IN` | NSE | INR (`₹`) | ₹1,000,000 |
| `US` | US equities / NASDAQ | USD (`$`) | $100,000 |

These are virtual balances and do not represent deposits or real buying power.

### P&L definitions

- **Long position unrealized P&L:** `(LTP - average entry price) × quantity`.
- **Short position mark-to-market P&L:** `(average entry price - LTP) × absolute quantity`. The valuation code understands signed/legacy short positions, but the order engine rejects new short positions.
- **Realized P&L:** the sum of realized P&L on filled closing orders, including BUY-to-cover exits for existing signed short positions.
- **Total P&L:** realized P&L plus unrealized P&L.
- **Equity:** available cash plus marked position market value.
- **P&L return:** total P&L divided by the portfolio's starting capital.

The backend fetches a quote for each open position when generating a portfolio snapshot. The frontend refreshes account data periodically and applies one-second display ticks when a usable live price is available. If no live quote is available, the UI falls back to the position's last stored price and then its average entry price.

## Architecture

| Service | Stack | Default address | Responsibilities |
| --- | --- | --- | --- |
| `frontend/` | React, Vite, Lightweight Charts | `http://localhost:5173` | Landing/auth pages, terminal, portfolio, and AI Lab |
| `backend/` | Node.js, Express, MongoDB, `ws` | `http://localhost:4000` | Authentication, paper-trading engine, portfolio/order APIs, Yahoo Finance data, and market WebSocket |
| `ai-service/` | Python, FastAPI, NumPy | `http://127.0.0.1:8000` | Signal evaluation, backtesting, and portfolio analysis |

Typical request/data flow:

1. The frontend calls the backend REST API for auth, market data, portfolios, and orders.
2. The backend reads/writes account state in MongoDB and obtains quotes/history through `yahoo-finance2`.
3. The backend broadcasts market data on `/ws/market` and checks open paper-position brackets against incoming ticks.
4. The frontend sends price arrays to the AI service for signal or backtest calculations.

The backend caches quote and history responses briefly. If Yahoo Finance is unavailable, quote responses can be marked as fallback data; fallback values should not be treated as live market prices.

## Requirements

- Node.js 20.19 or newer (or 22.12 or newer) and npm
- Python 3.10 or newer
- MongoDB, local or hosted
- Internet access for current Yahoo Finance quotes/history and Google sign-in

## Run locally

Start MongoDB and run each application service in its **own terminal**. The commands below use PowerShell from the repository root.

### 1. Configure and start the backend

Create `backend/.env` from the example and set at least a reachable `MONGODB_URI` and a long, random `JWT_SECRET`.

```powershell
cd backend
Copy-Item .env.example .env
npm install
node src/server.js
```

The backend waits for MongoDB before listening. Check `http://localhost:4000/health` after it starts.

### 2. Start the AI service

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

On macOS/Linux, activate the environment with `source .venv/bin/activate`. Check `http://127.0.0.1:8000/health`; FastAPI's interactive docs are at `http://127.0.0.1:8000/docs`.

### 3. Start the frontend

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL shown in the terminal (normally `http://localhost:5173`). You can create `frontend/.env` for non-default service URLs; see [Configuration](#configuration).

### macOS/Linux equivalents

From the repository root, copy the backend environment file with `cp backend/.env.example backend/.env`. Use the same `npm` and Python commands from their respective service directories; activate the AI environment with `source .venv/bin/activate`.

## Configuration

Never commit `.env` files, API credentials, OAuth secrets, database URLs, or production JWT secrets.

### Backend: `backend/.env`

| Variable | Required | Default / purpose |
| --- | --- | --- |
| `PORT` | No | `4000`; HTTP and WebSocket server port |
| `MONGODB_URI` | Yes | MongoDB connection string; example points to local `quantora_ai` database |
| `JWT_SECRET` | Yes | Secret used to sign authentication tokens; replace the example value |
| `FRONTEND_URL` | No | Allowed frontend origin; defaults include `http://localhost:5173` and `http://localhost:3000` |
| `GOOGLE_CLIENT_ID` | For Google sign-in | OAuth client ID used to verify Google credentials |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | For email OTP | SMTP connection and credentials |
| `EMAIL_FROM` | No | OTP sender address; defaults to `SMTP_USER` |

`backend/.env.example` contains the variable names and a local MongoDB example. Email OTP delivery requires valid SMTP settings.

### Frontend: `frontend/.env`

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:4000/api/v1` | Backend REST API base URL |
| `VITE_WS_URL` | `ws://localhost:4000` | Backend WebSocket base URL |
| `VITE_AI_URL` | `http://127.0.0.1:8000` | FastAPI service base URL |
| `VITE_GOOGLE_CLIENT_ID` | Empty | Enables Google sign-in; must match backend `GOOGLE_CLIENT_ID` |

Restart Vite after changing environment variables. Values prefixed with `VITE_` are bundled into the browser application and must never contain secrets.

### AI service environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:4000` | Additional CORS origins, comma-separated |
| `QUANTORA_LSTM_WEIGHTS` | Empty | Optional process environment variable containing the path to a compatible PyTorch LSTM checkpoint |

The AI service always allows the local frontend origin shown above. Set these values in the process environment before starting Uvicorn. PyTorch is optional and is not installed by the default requirements. Configure `QUANTORA_LSTM_WEIGHTS` only when a trained checkpoint uses the 17-feature order exposed by `/api/v1/models/status` and three output classes ordered `SELL`, `HOLD`, `BUY`. Without a valid checkpoint, the LSTM reports its sequence fallback status.

## Using the application

1. Open `/` to inspect the market preview and platform capabilities. Choose **Sign In** or **Create Account** to continue.
2. For email registration, configure SMTP, request an OTP, and verify it. Google sign-in is optional.
3. In `/terminal`, choose `IN` or `US`, select a symbol from Marketwatch, or open the command palette with `Ctrl+K`/`Cmd+K` to search.
4. Review the chart and quote, then use **Evaluate**. Inspect the ensemble signal, confidence, per-model votes, Random Forest regime, Isolation Forest anomaly state, rationale, indicators, and multi-timeframe confluence; use **Apply** to populate the ticket from a directional signal.
5. To scan the market, open the Screener, run it, apply a filter, and sort by a result column. Select a row to load that symbol in the terminal.
6. Submit a paper order from the Order Ticket. Set quantity and order type, and optionally expand **Risk & brackets** to enter a stop, target, or risk preset. Manual orders use the `Manual` setup tag. Filled orders update cash, positions, and order history.
7. To close an open position, use **Exit** in the Positions dock. The backend applies the opposing order side, adjusts cash, and records the realized close quantity, average entry, exit price, P&L, and setup tag.
8. Enable **Auto-Trade** only after reviewing its scope and risk limits. Choose active-symbol or watchlist scanning, set confidence, quantity/risk-sizing, cooldown, position and daily-loss limits, and monitor the Auto-Trade Log.
9. Open `/portfolio` to review market-specific performance, setup-tag statistics, portfolio-health analysis, and filtered order history.
10. Open `/ai-lab` to run a backtest, compare parameter variants, then play, pause, step, or scrub through historical bars at the selected replay speed.

### Order and risk notes

- BUY orders require sufficient available cash and receive validated stop-loss/target defaults when optional bracket values are blank.
- SELL orders close existing long positions; selling more than the held quantity is rejected. BUY orders can close an existing signed short position, but cannot open a new short position.
- Daily loss, cooldown, confidence, maximum-position, and quantity limits are paper-engine controls, not protection against real-market losses.
- Market orders use the backend's quote at execution time. Limit and stop-loss order types currently fill immediately at the submitted price (or the quote when no price is supplied); they are not queued as pending trigger orders. Bracket stop-loss/target exits are a separate feature.
- Prices and order fills may differ from the chart or last displayed quote.

## HTTP API and WebSocket

Backend API routes (except `/health`) are rooted at `/api/v1`. Paper routes require an authenticated bearer token.

### Backend REST API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | No | Create/register an account |
| `POST` | `/auth/register/send-otp` | No | Send registration verification code |
| `POST` | `/auth/register/verify-otp` | No | Verify code and complete registration |
| `POST` | `/auth/login` | No | Sign in |
| `POST` | `/auth/google` | No | Google sign-in |
| `POST` | `/auth/forgot-password/send-otp` | No | Send password-reset code |
| `POST` | `/auth/forgot-password/reset` | No | Reset password |
| `GET` | `/auth/me` | Yes | Get the current user |
| `GET` | `/market/quotes?market=IN&symbols=RELIANCE,TCS` | No | Get watchlist and requested quotes |
| `GET` | `/market/quotes/:symbol?market=US` | No | Get a single quote |
| `GET` | `/market/history?symbol=RELIANCE&market=IN&interval=15m&limit=120` | No | Get OHLC history |
| `GET` | `/market/company?symbol=AAPL&market=US` | No | Get company/fundamental data |
| `GET` | `/market/search?q=bank&market=IN` | No | Search symbols |
| `GET` | `/paper/portfolios` | Yes | Get portfolio snapshots and positions |
| `POST` | `/paper/orders` | Yes | Place a paper order |
| `GET` | `/paper/orders` | Yes | Get order history; optional `portfolioId` query |
| `GET` | `/paper/stats/setup-tags?portfolioId=...` | Yes | Get closed-trade statistics by setup tag |

The backend also exposes `GET /health` at the service root.

#### Place a paper order

Send an authenticated request to `POST /api/v1/paper/orders`. `portfolioId` must refer to the user's portfolio for the selected market.

```http
POST /api/v1/paper/orders
Authorization: Bearer <access-token>
Content-Type: application/json
```

```json
{
  "portfolioId": "<portfolio-id>",
  "symbol": "RELIANCE",
  "market": "IN",
  "side": "BUY",
  "orderType": "MARKET",
  "qty": 10,
  "setupTag": "Manual"
}
```

For long BUY entries, `stopLoss` and `target` are optional; omit them to use validated defaults. Explicit bracket values must be directional relative to the execution price. SELL orders close existing long quantity; BUY orders may cover an existing signed short position. Opening new short positions and `allowShort` are not supported. Filled close orders persist `closedQty`, `avgPrice`, `exitPrice`, `realizedPnl`, and `closedAt` alongside their market, symbol, side, and setup tag.

### AI service API

The FastAPI interactive schema is available at `/docs`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health |
| `GET` | `/api/v1/models/status` | Model dependencies, runtime/fallback state, feature columns, and LSTM checkpoint availability |
| `POST` | `/api/v1/signals/evaluate` | Evaluate a symbol/market and supplied price series |
| `POST` | `/api/v1/backtest` | Backtest a strategy configuration over supplied prices |
| `POST` | `/api/v1/portfolio/analyze` | Analyze allocation and concentration from supplied holdings |

#### Evaluate a signal

`prices` is a sequence of numeric closing prices and requires at least two values. An optional `candles` array can provide aligned OHLCV data for the shared feature pipeline. Omitting it preserves compatibility with price-only clients.

```json
{
  "symbol": "RELIANCE",
  "market": "IN",
  "prices": [1451.2, 1455.4],
  "candles": [
    {"open": 1450.0, "high": 1454.0, "low": 1449.0, "close": 1451.2, "volume": 120000},
    {"open": 1451.2, "high": 1457.0, "low": 1450.5, "close": 1455.4, "volume": 132000}
  ],
  "availableCash": 100000,
  "riskPercent": 1
}
```

Signal responses retain the existing terminal fields and add `models` (XGBoost, LightGBM, LSTM, Random Forest regime, Isolation Forest anomaly) and `featureSummary`. Each model result includes availability/mode information so the UI can distinguish a fitted model from a fallback.

#### Backtest request

`POST /api/v1/backtest` accepts at least ten prices. Optional parameters include `shortWindow`, `longWindow`, `rsiBuyThreshold`, `rsiSellThreshold`, `initialCapital`, and positive `atrMultiplier`.

### Market WebSocket

Connect to `ws://localhost:4000/ws/market`. To add symbols to the WebSocket watchlist, send:

```json
{
  "type": "subscribe",
  "market": "IN",
  "symbols": ["RELIANCE", "TCS"]
}
```

The server broadcasts messages shaped like:

```json
{
  "type": "ticks",
  "ts": 1760000000000,
  "quotes": {
    "IN": [],
    "US": []
  }
}
```

The `quotes` arrays contain symbols registered for each market by the server and symbols needed for paper-position bracket monitoring. The server polls on an approximately five-second schedule when clients are connected or open brackets need monitoring; tick payloads are sent to connected clients.

## Development and tests

Commands are run from each service directory:

```powershell
# frontend/
npm run lint
npm run build
npm run preview

# backend/
npm test

# ai-service/ (if pytest tests are added)
python -m pytest
```

`npm run build` produces the static frontend bundle in `frontend/dist/`. The backend test suite uses Node's built-in test runner (`node --test`).

## Troubleshooting

| Symptom | Checks |
| --- | --- |
| Backend exits before listening | Confirm MongoDB is running and `MONGODB_URI` is correct. Check backend terminal output. |
| Frontend reports API/network errors | Confirm the backend is listening on port `4000`; verify `VITE_API_URL` and `FRONTEND_URL`; restart Vite after changing `.env`. |
| AI evaluation says the service is offline | Start Uvicorn from `ai-service/`; verify `VITE_AI_URL` and `http://127.0.0.1:8000/health`. |
| Google sign-in is unavailable or rejects credentials | Configure the same OAuth client ID in frontend `VITE_GOOGLE_CLIENT_ID` and backend `GOOGLE_CLIENT_ID`; check authorized origins in Google Cloud. |
| Email OTP does not arrive | Configure SMTP credentials, sender, and port; inspect backend logs and spam folders. |
| Quotes or history are missing | Check internet access and Yahoo Finance availability. Fallback data is not a real quote; retry later and check the returned quote source. |
| Browser blocks requests with CORS errors | Use a frontend origin allowed by backend CORS and add any extra origin to `ALLOWED_ORIGINS` for the AI service. |
| Port already in use | Change backend `PORT`, frontend Vite port settings, or AI Uvicorn `--port`; update the corresponding frontend URLs. |

## Repository layout

```text
.
├── README.md
├── LICENSE
├── frontend/
│   ├── src/
│   │   ├── components/       # Navbar, live chart, shared UI
│   │   ├── context/          # Authentication context
│   │   ├── pages/            # Home, auth, terminal, AI Lab, portfolio
│   │   ├── services/         # Backend API clients
│   │   ├── styles/           # Terminal and app styles
│   │   └── utils/            # Currency and position P&L helpers
│   └── README.md
├── backend/
│   ├── src/
│   │   ├── config/           # MongoDB connection
│   │   ├── controllers/      # HTTP route handlers
│   │   ├── middleware/       # Authentication
│   │   ├── models/           # User, portfolio, position, order
│   │   ├── paper-trading/    # Order execution, snapshots, bracket exits
│   │   ├── routes/           # Auth, market, paper APIs
│   │   ├── services/         # Auth and market-data providers
│   │   └── ws/               # Market tick WebSocket
│   └── test/
└── ai-service/
    ├── app/
    │   ├── main.py           # FastAPI routes
    │   ├── indicators.py     # Signals, backtests, portfolio analysis
    │   └── schemas.py        # Request/response validation
    └── requirements.txt
```

## Security and data notes

- Use strong, unique secrets and private database credentials outside local development.
- Do not expose MongoDB publicly or commit environment files.
- Authenticated backend routes use bearer tokens; the local JWT expiration is seven days.
- Google OAuth requires correctly configured client IDs and allowed origins.
- Paper account values are stored in MongoDB. Market prices are external data and may be stale or missing.
- This repository is a development application; review authentication, deployment, logging, rate limiting, and operational security before exposing it publicly.

## License

Quantora AI is distributed under the MIT License. See [LICENSE](./LICENSE).
