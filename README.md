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

### Trading terminal

The protected `/terminal` page provides a three-pane workstation:

- **Marketwatch:** search and select NSE/US symbols, view quotes, and page through the watchlist.
- **Chart stage:** review Yahoo Finance OHLC history with candlesticks, volume, timeframes, and signal/entry levels.
- **Order ticket:** configure a paper order's market, limit, or stop-loss type; set bracket levels and setup tags.
- **Activity dock:** inspect positions, orders, fundamentals, screener results, and the Auto-Trade log.

### Signals and automation

The FastAPI service evaluates supplied price history using deterministic technical indicators, including SMA(5/15), EMA(9/21), MACD, RSI(14), an ATR-style volatility measure, and a VWAP proxy. The current implementation calculates the volatility measure from absolute close-to-close changes and the VWAP proxy as the unweighted mean of supplied closes; neither uses intraday volume. SMA/RSI rule scores determine the action, while MACD and the market-regime classifier add context. The service returns a `BUY`, `SELL`, or `HOLD` signal, a confidence estimate, rationale, and suggested risk levels. This is indicator-based analysis, not a trained or predictive machine-learning model.

Auto-Trade can scan the active symbol or watchlist and applies configured confidence, cooldown, position-count, daily-loss, and available-cash checks. Stop-loss/target brackets are evaluated by the backend when market ticks arrive. The paper engine currently does **not** support opening short positions; `SELL` orders must be covered by an open long position.

### Portfolio and AI Lab

- **`/portfolio`:** review cash, equity, realized/unrealized/total P&L, open positions, closed-trade statistics, and setup-tag performance.
- **`/ai-lab`:** run strategy backtests, compare parameter sets, and inspect historical replay. The current backtester has configurable short/long moving-average windows, RSI buy/sell thresholds, initial capital, and an optional ATR-style stop.
- **`/auth`:** register, verify email OTP, sign in, reset a password, or use Google sign-in when configured.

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
- **Realized P&L:** the sum of realized P&L on filled closing `SELL` orders.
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

### AI service: `ai-service/.env`

| Variable | Default | Purpose |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:4000` | Additional CORS origins, comma-separated |

The AI service always allows the local frontend origin shown above.

## Using the application

1. Open `/` and choose **Sign In** or **Create Account**.
2. For email registration, configure SMTP, request an OTP, and verify it. Google sign-in is optional.
3. After authentication, open `/terminal`, choose `IN` or `US`, and select a symbol from Marketwatch.
4. Use **Evaluate** to request a signal. Review its confidence, indicators, regime, rationale, and bracket levels before applying it.
5. Submit a paper order from the Order Ticket. Filled orders update cash, positions, and order history.
6. To close an open long position, use **Exit** in the positions dock. The backend credits proceeds, records realized P&L and setup tag, and refreshes the account snapshot.
7. Use **Auto-Trade** only after reviewing its scope and risk limits. The log shows scans, skips, executions, and errors.
8. Open `/portfolio` to review account performance or `/ai-lab` to test strategy parameters on historical prices.

### Order and risk notes

- BUY orders require sufficient available cash and receive validated stop-loss/target defaults when optional bracket values are blank.
- SELL orders close an existing long position; selling more than the held quantity is rejected.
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

For BUY orders, `stopLoss` and `target` are optional; omit them to use validated defaults. Explicit bracket values must be directional relative to the execution price. SELL orders close existing long quantity; `allowShort` is not supported.

### AI service API

The FastAPI interactive schema is available at `/docs`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Service health |
| `POST` | `/api/v1/signals/evaluate` | Evaluate a symbol/market and supplied price series |
| `POST` | `/api/v1/backtest` | Backtest a strategy configuration over supplied prices |
| `POST` | `/api/v1/portfolio/analyze` | Analyze allocation and concentration from supplied holdings |

#### Evaluate a signal

`prices` is a sequence of numeric closing prices. The request schema requires at least two values.

```json
{
  "symbol": "RELIANCE",
  "market": "IN",
  "prices": [1451.2, 1455.4, 1449.8, 1460.1, 1464.7],
  "availableCash": 100000,
  "riskPercent": 1
}
```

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
