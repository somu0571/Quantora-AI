# Quantora AI

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
![Frontend: React and Vite](https://img.shields.io/badge/Frontend-React%20%2B%20Vite-646CFF)
![Backend: Node and Express](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express-339933)
![AI service: Python and FastAPI](https://img.shields.io/badge/AI%20service-Python%20%2B%20FastAPI-009688)

Quantora AI is an educational quantitative paper-trading workstation for India's NSE market and US equities. It combines a **MERN application layer** (MongoDB, Express, React, and Node.js) with a **Python FastAPI** service for quantitative signals, model inference, backtesting, and portfolio analysis.

> **Paper trading only.** Quantora AI does not connect to a brokerage and does not submit real orders. Market data may be delayed, incomplete, stale, or unavailable. Signals and backtests are educational tools—not financial advice, investment recommendations, or a guarantee of results.

## Contents

- [Overview](#overview)
- [Implemented functionality](#implemented-functionality)
- [Markets and paper portfolios](#markets-and-paper-portfolios)
- [Technology and architecture](#technology-and-architecture)
- [AI/ML methodology](#aiml-methodology)
- [Requirements](#requirements)
- [Local installation and startup](#local-installation-and-startup)
- [Configuration](#configuration)
- [Using the application](#using-the-application)
- [API reference](#api-reference)
- [Development and testing](#development-and-testing)
- [Troubleshooting](#troubleshooting)
- [Repository structure](#repository-structure)
- [Security and operational considerations](#security-and-operational-considerations)
- [Implemented scope and possible future work](#implemented-scope-and-possible-future-work)
- [License](#license)

## Overview

The application separates market practice from real-money trading. Users can inspect NSE and US quotes, evaluate indicators and model outputs, place simulated orders, review portfolio performance, and test strategies against historical prices.

| Route | Access | Purpose |
| --- | --- | --- |
| `/` | Public | Product overview, quote strip, interactive market preview, feature and model summaries |
| `/login` | Public | Sign in, create an account with email OTP, reset a password, or use Google sign-in |
| `/auth` | Public alias | Authentication page; retained as an alternate route |
| `/terminal` | Authenticated | Multi-pane marketwatch, chart, AI research, order ticket, screener, and activity dock |
| `/portfolio` | Authenticated | Market-specific balances, positions, P&L, setup-tag statistics, and portfolio analysis |
| `/ai-lab` | Authenticated | Model diagnostics, strategy backtests, comparisons, replay, and setup-tag performance |

## Implemented functionality

### Landing page

The public landing page includes:

- Quote pills for RELIANCE, TCS, HDFCBANK, INFY, AAPL, and NVDA, populated from the market quote service.
- A symbol-selectable preview terminal with OHLC candles, selectable timeframes, quote change, signal summary, and suggested stop/target levels.
- Platform capability cards, five-model summaries, and separate INR/NSE and USD/US market coverage.
- Account links that open registration or sign-in; authenticated users are directed to the terminal.

### Trading terminal

The authenticated `/terminal` page provides a multi-pane workstation:

- **Navigation and account strip:** switch between `IN` and `US`; navigate to Terminal, AI Lab, and Portfolio; view feed status, account controls, available cash, used margin, equity, and realized, unrealized, and total P&L.
- **Marketwatch:** search symbols, browse up to five watchlist pages, inspect quote changes, and use the selected-symbol BUY, SELL, or AI quick action.
- **Chart stage:** review Yahoo Finance OHLC candlesticks and volume; switch `1m`, `5m`, `15m`, `1h`, or `1d` intervals; fit the chart and inspect live-price, entry, AI target, and stop lines.
- **AI study bar and tabs:** inspect signal, confidence, regime, RSI, ATR, suggested stop/target/quantity, rationale, secondary indicators, multi-timeframe confluence, and risk sizing.
- **Right dock:** use the Order Ticket, AI Quant summary, or compact Screener. The ticket supports BUY/SELL selection, quantity/value, order type, directional bracket controls, risk presets, and submission feedback.
- **Activity dock:** view Positions, Orders, Screener, Fundamentals, and Auto-Trade Log. Position rows show LTP/P&L and an Exit action; order rows show fill, bracket, setup tag, exit reason, and status.
- **Command palette:** press `Ctrl+K` or `Cmd+K` to search symbols, switch markets, evaluate the active symbol, or toggle Auto-Trade. Press `Esc` to close the palette and expanded AI study popovers.

The full Screener evaluates the active market's watchlist. Filters include All, BUY, SELL, RSI oversold (`RSI < 30`), overbought (`RSI > 70`), and high volatility (`HIGH_VOL_CHOP` regime or ATR ratio of at least 2%). Results can be sorted by displayed columns and selected to load a symbol in the terminal.

### Signals and Auto-Trade

The FastAPI service builds shared OHLCV features, evaluates the model ensemble, and returns a BUY/SELL/HOLD signal with confidence, regime, rationale, bracket suggestions, and quantity information. The terminal exposes per-model summaries, feature details, anomaly status, and multi-timeframe confluence.

Auto-Trade can scan the active symbol or watchlist. It applies the configured confidence threshold, cooldown, maximum-position count, daily-loss limit, and available-cash/quantity checks. If the active symbol has no actionable position-side signal, active-symbol scope can scan watchlist candidates. When the configured daily-loss percentage is absent or non-positive, the terminal uses a fallback limit of ₹25,000 for `IN` or $500 for `US`. The optional **Skip on Anomaly** control skips signals flagged by Isolation Forest or its statistical fallback and records the reason in Auto-Trade Log.

Risk-sized quantity can use the model/service recommendation; otherwise the configured order quantity is bounded by available cash. BUY entries receive directional stop-loss/target defaults and the `AI Signal` setup tag. Manual orders use the `Manual` tag. The backend checks position brackets as market ticks arrive.

The paper engine does **not** open new short positions. Existing signed/legacy short positions can be reduced or closed with BUY orders or directional bracket exits.

### Portfolio and AI Lab

- **`/portfolio`:** review the selected market's cash, used margin, equity, realized/unrealized/total P&L and return, win statistics, live position rows, and India/US portfolio cards. Setup Tag Performance groups closed trades by tag. AI Portfolio Health Doctor reports diversification/concentration notes and rebalancing suggestions. The bounded Order Book can filter All/BUY/SELL.
- **`/ai-lab`:** inspect dependency, model-runtime, feature, and LSTM checkpoint status; compare model signal/regime predictions across symbols or 40/80/120-bar lookbacks; run an SMA/RSI/ATR backtest and compare Current/Trend/Conservative parameter variants; inspect net return, trade count, win rate, drawdown, final equity, net P&L, and equity curve. Historical Replay can play, pause, step, or scrub bars at `1x`, `5x`, or `20x`. An execution audit feed and setup-tag performance table provide additional context.
- **Authentication:** register with email verification OTP, sign in with email/password, reset a password by OTP, or use Google sign-in when configured. Protected pages return users to the requested route after authentication.

## Markets and paper portfolios

New accounts receive separate paper portfolios:

| Market code | Exchange focus | Currency | Default starting capital |
| --- | --- | --- | ---: |
| `IN` | NSE | INR (`₹`) | ₹1,000,000 |
| `US` | US equities / NASDAQ | USD (`$`) | $100,000 |

These are virtual balances. They are not deposits, real buying power, or funds held by a broker.

### P&L definitions

- **Long unrealized P&L:** `(LTP - average entry price) × quantity`.
- **Signed short unrealized P&L:** `(average entry price - LTP) × absolute quantity`. The valuation code understands existing signed/legacy short positions, but the order engine rejects new short positions.
- **Realized P&L:** sum of realized P&L on filled closing orders, including BUY-to-cover exits for existing signed short positions.
- **Total P&L:** realized P&L plus unrealized P&L.
- **Equity:** available cash plus marked position market value.
- **P&L return:** total P&L divided by the portfolio's starting capital.

Portfolio snapshots request prices for open positions. The terminal reevaluates its displayed position-price map once per second from the latest available live quote/tick; the Portfolio page updates when WebSocket quotes arrive and during its periodic account refresh. Both fall back to the position's stored LTP/current price and then its average entry price when a usable quote is not available. The market WebSocket broadcasts on an approximately five-second schedule; the terminal's one-second UI update is not a one-second external-data guarantee.

## Technology and architecture

### Technology stack

| Layer | Technologies | Responsibilities |
| --- | --- | --- |
| Frontend | React, Vite, React Router, Lightweight Charts, Recharts | Landing/auth pages, terminal, portfolio, AI Lab, charts, and browser-side service clients |
| Backend | Node.js, Express, MongoDB, Mongoose, `ws` | Authentication, paper-trading engine, portfolio/order APIs, market data, and WebSocket feed |
| Market data | `yahoo-finance2` | Quote, historical OHLC, and company/fundamental data retrieval |
| Email/auth | Nodemailer, `bcryptjs`, JSON Web Tokens, Google OAuth client | Email OTP delivery, password hashing, bearer-token auth, and optional Google sign-in |
| AI service | Python, FastAPI, Pydantic, NumPy, scikit-learn, XGBoost, LightGBM | Signals, model status, backtesting, and portfolio analysis |
| Optional sequence model | PyTorch | Loads an externally supplied compatible LSTM checkpoint; PyTorch is not in the default requirements |

### Service addresses

| Service | Default address |
| --- | --- |
| Vite frontend | `http://localhost:5173` |
| Express backend | `http://localhost:4000` |
| Backend market WebSocket | `ws://localhost:4000/ws/market` |
| FastAPI AI service | `http://127.0.0.1:8000` |
| FastAPI interactive documentation | `http://127.0.0.1:8000/docs` |
| MongoDB | `mongodb://127.0.0.1:27017/quantora_ai` in the backend example configuration |

### Architecture diagram

```mermaid
flowchart LR
    Browser["Browser UI<br/>React + Vite"]
    Backend["Node.js + Express<br/>REST API and market WebSocket"]
    Database[("MongoDB<br/>users, portfolios, positions, orders")]
    MarketData["Yahoo Finance<br/>yahoo-finance2"]
    AI["Python FastAPI<br/>signals, backtests, portfolio analysis"]
    Models["XGBoost · LightGBM · optional LSTM<br/>Random Forest · Isolation Forest"]

    Browser <-->|"HTTP JSON: auth, market, paper trading"| Backend
    Browser <-->|"WebSocket: /ws/market"| Backend
    Backend <-->|"read and write application data"| Database
    Backend -->|"quotes, history, company data"| MarketData
    Browser -->|"signal, backtest, and analysis requests"| AI
    AI --> Models
```

### Request and data flow

1. The browser uses the backend REST API for authentication, market data, portfolios, orders, and setup-tag statistics.
2. The backend persists account and paper-trading state in MongoDB and retrieves market data through `yahoo-finance2`.
3. The backend broadcasts market data over `/ws/market` and checks open paper-position brackets against incoming ticks.
4. The frontend calls the AI service directly for signal evaluation, backtests, model status, and portfolio analysis.

The backend caches quote and history responses briefly. If Yahoo Finance is unavailable, quote responses can be marked as fallback data; fallback values are not real-time market quotes.

## AI/ML methodology

### Shared OHLCV feature pipeline

`ai-service/app/features.py` normalizes supplied candles and creates 17 finite tabular input features. Price-only requests remain supported; they are converted into close-only candle rows with zero volume.

| Feature group | Model input features |
| --- | --- |
| Returns | `return_1`, `return_3`, `return_5`, `return_15` |
| Moving-average distance | `sma_5_distance`, `sma_15_distance`, `ema_9_distance`, `ema_21_distance` |
| MACD | `macd_line`, `macd_signal`, `macd_histogram` |
| Price/volume and momentum | `vwap_distance`, `rsi_14`, `relative_volume` |
| Volatility/range | `atr_14_pct`, `rolling_volatility`, `high_low_range_ratio` |

The feature summary also exposes raw `atr_14` and `vwap`. VWAP uses typical price weighted by volume; when cumulative volume is zero, the pipeline uses a cumulative-close fallback. Rolling volatility uses the standard deviation of a 20-bar window of one-bar returns, and relative volume compares volume with its 20-bar rolling mean. Missing or non-finite intermediate values are normalized to finite values before model evaluation.

### Five-model stack

| Model | Role | Runtime behavior |
| --- | --- | --- |
| XGBoost | Directional `BUY` / `HOLD` / `SELL` probabilities | Fit on supplied rolling history for each evaluation when enough labeled history and classes are available; otherwise return a named indicator fallback |
| LightGBM | Short-horizon directional classification | Fit on supplied rolling history for each evaluation; same insufficient-history and dependency fallbacks |
| LSTM | Sequential price-pattern bias and confidence | Uses a 30-bar sequence and a compatible externally configured PyTorch checkpoint; otherwise returns a sequence fallback |
| Random Forest | `TRENDING`, `RANGE_BOUND`, or `HIGH_VOL_CHOP` regime | Fits on supplied features for each evaluation when history/regime variation is sufficient; otherwise returns the indicator regime |
| Isolation Forest | Recent price, range, volatility, and volume anomaly flag/score | Fits on recent feature history when available; otherwise uses a robust statistical fallback |

XGBoost and LightGBM labels use three-bar forward returns compared with an ATR-aware threshold. The directional ensemble blends the base indicator signal (weight `0.40`) with available XGBoost (`0.25`), LightGBM (`0.25`), and LSTM (`0.10`) predictions; unavailable directional models are omitted and the remaining weights are normalized. When no directional model is available, the base signal is returned. Random Forest regime and Isolation Forest anomaly outputs are contextual model results, not additional directional votes.

Tree models are **not** globally trained or persisted. They are fitted from the history supplied for an evaluation. The service does not ship an LSTM checkpoint or a model-training pipeline. Model status at `GET /api/v1/models/status` reports the feature columns, 30-bar sequence window, installed optional dependencies, and each model's runtime/fallback state. Tree feature-importance values are exposed when available.

The service returns the ensemble signal and confidence alongside model outputs, feature summary, rationale/reasons, regime, suggested stop-loss/target, and recommended quantity where the request supplies the required cash/risk inputs. Safe fallbacks are designed to keep the API usable with short histories or unavailable optional weights; they do not imply predictive accuracy.

## Requirements

- Node.js `20.19+` or `22.12+` and npm
- Python `3.10+`
- MongoDB, local or hosted
- Internet access for Yahoo Finance quote/history requests and Google sign-in
- SMTP credentials if email OTP delivery is required
- A Google OAuth client ID if Google sign-in is required

The repository does not define a root-level install or start command. Install and run each service from its own directory.

## Local installation and startup

Start MongoDB first. Run each service below in a **separate terminal**. PowerShell commands are shown for Windows, starting at the repository root.

### 1. Configure and start the backend

```powershell
cd backend
Copy-Item .env.example .env
```

Edit the generated `.env` and set a reachable `MONGODB_URI` and a long, unique `JWT_SECRET`. Configure SMTP or Google OAuth only if you intend to use those sign-in flows. Then install and start:

```powershell
npm install
node src/server.js
```

The backend connects to MongoDB before it starts listening. Check `http://localhost:4000/health` after startup.

### 2. Install and start the AI service

```powershell
cd ai-service
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Check `http://127.0.0.1:8000/health`; the interactive API schema is at `http://127.0.0.1:8000/docs`. On macOS/Linux, activate the virtual environment with `source .venv/bin/activate`.

### 3. Install and start the frontend

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). Optional frontend service URLs can be set in `frontend/.env`; see [Configuration](#configuration).

### macOS/Linux equivalents

From the repository root, create the backend environment file with:

```sh
cp backend/.env.example backend/.env
```

Run the same `npm` and Python commands from their respective service directories. Activate the AI virtual environment with `source .venv/bin/activate`.

## Configuration

Never commit `.env` files, API credentials, OAuth secrets, database URLs, or production JWT secrets.

### Backend: `backend/.env`

The tracked `backend/.env.example` contains a local MongoDB example and empty optional email/OAuth settings.

| Variable | Required | Default/example and purpose |
| --- | --- | --- |
| `PORT` | No | `4000`; Express HTTP and WebSocket port |
| `MONGODB_URI` | Yes | MongoDB connection string; example: `mongodb://127.0.0.1:27017/quantora_ai` |
| `JWT_SECRET` | Yes | Secret used to sign authentication tokens; replace the example value with a long random secret |
| `FRONTEND_URL` | No | Allowed frontend origin; example: `http://localhost:5173`. The server also allows `http://localhost:5173` and `http://localhost:3000` |
| `GOOGLE_CLIENT_ID` | For Google sign-in | OAuth client ID used to verify Google credentials |
| `SMTP_HOST` | For email OTP | SMTP server hostname |
| `SMTP_PORT` | For email OTP | SMTP port; defaults to `587` in the mailer |
| `SMTP_USER` | For email OTP | SMTP username |
| `SMTP_PASS` | For email OTP | SMTP password or provider app password |
| `EMAIL_FROM` | No | OTP sender address; defaults to `SMTP_USER` |

Valid SMTP settings are required for email registration and password-reset OTP delivery.

### Frontend: `frontend/.env`

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | Empty on Vercel; `http://localhost:4000/api/v1` in development | Backend REST API base URL |
| `VITE_WS_URL` | `ws://localhost:4000` | Backend WebSocket base URL |
| `VITE_AI_URL` | Empty on Vercel; `http://127.0.0.1:8000` in development | FastAPI service base URL |
| `VITE_GOOGLE_CLIENT_ID` | Empty | Enables Google sign-in; must match backend `GOOGLE_CLIENT_ID` |

Restart Vite after changing environment variables. Values prefixed with `VITE_` are bundled into the browser application and must never contain secrets.

### Vercel deployment

Deploy from the repository root. Vercel builds the frontend and routes the Node and Python APIs through same-origin serverless functions. Configure `MONGODB_URI` with the MongoDB Atlas connection string and set `JWT_SECRET` in the Vercel project environment. Set `FRONTEND_URL` when using a custom domain; Vercel deployment URLs are also allowed automatically. Leave `VITE_API_URL` and `VITE_AI_URL` unset (or empty) to use same-origin `/api/...` routes. Since Vercel serverless functions do not provide the persistent market WebSocket, the terminal falls back to polling market quotes every four seconds.

### AI service process environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:4000` | Additional CORS origins, comma-separated. The service always includes `http://localhost:5173`. |
| `QUANTORA_LSTM_WEIGHTS` | Empty | Optional path to a compatible PyTorch LSTM checkpoint |

Set these variables in the process environment before starting Uvicorn. PyTorch is optional and is not installed by `requirements.txt`. A compatible checkpoint must use 17 input features and three output classes ordered `SELL`, `HOLD`, `BUY`; without a valid checkpoint, the LSTM reports a sequence fallback.

## Using the application

1. Open `/` to inspect the live quote strip, interactive market preview, and platform capabilities.
2. Choose **Sign In** or **Create Account**. Email registration requires SMTP configuration, an OTP request, and code verification. Google sign-in is optional.
3. In `/terminal`, choose `IN` or `US`, select a symbol from Marketwatch, or open the command palette with `Ctrl+K`/`Cmd+K`.
4. Review the quote and chart, then select **Evaluate**. Inspect the ensemble signal, confidence, per-model predictions, Random Forest regime, Isolation Forest anomaly state, rationale, indicators, and multi-timeframe confluence. Use **Apply** to populate the order ticket from a directional signal.
5. To scan the market, open the Screener, run it, apply a filter, and sort by a result column. Select a row to load that symbol in the terminal.
6. Submit a paper order from the Order Ticket. Set quantity and order type, and optionally expand **Risk & brackets** to enter a stop, target, or risk preset. Manual orders use the `Manual` setup tag. Filled orders update cash, positions, and order history.
7. To close an open position, use **Exit** in the Positions dock. The backend applies the opposing order side, adjusts cash, and records the realized close quantity, average entry, exit price, P&L, and setup tag.
8. Enable **Auto-Trade** only after reviewing its scope and risk limits. Choose active-symbol or watchlist scanning, set confidence, quantity/risk-sizing, cooldown, position and daily-loss limits, and monitor Auto-Trade Log.
9. Open `/portfolio` to review market-specific performance, setup-tag statistics, portfolio-health analysis, and filtered order history.
10. Open `/ai-lab` to run a backtest, compare parameter variants, then play, pause, step, or scrub through historical bars at the selected replay speed.

### Order and risk notes

- BUY orders require sufficient available cash and receive validated stop-loss/target defaults when optional bracket values are blank.
- SELL orders close existing long positions; selling more than the held quantity is rejected. BUY orders can close an existing signed short position, but cannot open a new short position.
- Auto-Trade confidence, cooldown, maximum-position, daily-loss, and quantity limits are paper-engine controls—not protection against real-market losses.
- Market orders use the backend's quote at execution time. LIMIT and STOP_LOSS order types currently fill immediately at the submitted price (or the quote when no price is supplied); they are not queued as pending trigger orders. Bracket stop-loss/target exits are a separate feature.
- Prices and order fills may differ from the chart or last displayed quote.

## API reference

Backend REST endpoints (except `/health`) are rooted at `/api/v1`. Paper routes require an authenticated bearer token. FastAPI's interactive schema is available at `http://127.0.0.1:8000/docs`.

### Backend REST API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | No | Backend health and MongoDB service identifier |
| `POST` | `/api/v1/auth/register` | No | Register an account |
| `POST` | `/api/v1/auth/register/send-otp` | No | Send registration verification code |
| `POST` | `/api/v1/auth/register/verify-otp` | No | Verify code and complete registration |
| `POST` | `/api/v1/auth/login` | No | Sign in with email/password |
| `POST` | `/api/v1/auth/google` | No | Google sign-in |
| `POST` | `/api/v1/auth/forgot-password/send-otp` | No | Send password-reset code |
| `POST` | `/api/v1/auth/forgot-password/reset` | No | Reset password |
| `GET` | `/api/v1/auth/me` | Yes | Get the current user |
| `GET` | `/api/v1/market/quotes?market=IN&symbols=RELIANCE,TCS` | No | Get watchlist and requested quotes |
| `GET` | `/api/v1/market/quotes/:symbol?market=US` | No | Get one quote |
| `GET` | `/api/v1/market/history?symbol=RELIANCE&market=IN&interval=15m&limit=120` | No | Get OHLC history |
| `GET` | `/api/v1/market/company?symbol=AAPL&market=US` | No | Get company/fundamental data |
| `GET` | `/api/v1/market/search?q=bank&market=IN` | No | Search symbols |
| `GET` | `/api/v1/paper/portfolios` | Yes | Get portfolio snapshots and positions |
| `POST` | `/api/v1/paper/orders` | Yes | Place a paper order |
| `GET` | `/api/v1/paper/orders?portfolioId=...` | Yes | Get order history; `portfolioId` is optional |
| `GET` | `/api/v1/paper/stats/setup-tags?portfolioId=...` | Yes | Get closed-trade statistics by setup tag |

#### Place a paper order

`portfolioId` must refer to the authenticated user's portfolio for the selected market.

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

For long BUY entries, `stopLoss` and `target` are optional; omitting them uses validated defaults. Explicit bracket values must be directional relative to the execution price. SELL orders close existing long quantity; BUY orders may cover an existing signed short position. Opening new short positions and `allowShort` are not supported. Filled close orders persist `closedQty`, `avgPrice`, `exitPrice`, `realizedPnl`, and `closedAt`, along with market, symbol, side, and setup tag.

### AI service API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | AI service health |
| `GET` | `/api/v1/models/status` | Model dependencies/runtime/fallback state, feature columns, sequence window, and LSTM checkpoint availability |
| `POST` | `/api/v1/signals/evaluate` | Evaluate a symbol/market and supplied price series or OHLCV candles |
| `POST` | `/api/v1/backtest` | Backtest a strategy configuration over supplied prices |
| `POST` | `/api/v1/portfolio/analyze` | Analyze allocation and concentration from supplied holdings |

#### Evaluate a signal

`prices` is a numeric closing-price sequence with at least two values. An optional `candles` array supplies OHLCV data to the shared feature pipeline. If candle volume is omitted, it defaults to zero. Price-only requests remain supported.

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

The response retains terminal fields such as `symbol`, `market`, `lastPrice`, `signal`, `confidence`, `indicators`, `rationale`, `reasons`, `regime`, `atr`, `suggestedStopLoss`, `suggestedTarget`, and `recommendedQty`. It also includes `models` (XGBoost, LightGBM, LSTM, Random Forest regime, Isolation Forest anomaly) and `featureSummary`. Model results expose availability/mode information so clients can distinguish a fitted model from a fallback.

#### Backtest and portfolio-analysis requests

`POST /api/v1/backtest` accepts at least ten closing prices. Optional parameters include `shortWindow`, `longWindow`, `rsiBuyThreshold`, `rsiSellThreshold`, `initialCapital`, and positive `atrMultiplier`.

`POST /api/v1/portfolio/analyze` accepts a `positions` array with `symbol`, optional `market`, `quantity`, `avgBuyPrice`, optional `currentPrice` and `sector`, plus `cashBalance` and `currency`.

### Market WebSocket

Connect to `ws://localhost:4000/ws/market`. To add symbols to the server's market watchlist, send:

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

The quote arrays contain symbols registered through WebSocket subscriptions for each market and symbols needed for paper-position bracket monitoring. The backend polls on an approximately five-second schedule while clients are connected or open brackets need monitoring. The subscription watchlist is shared at the server level; the WebSocket currently broadcasts market data to connected clients and is not a private per-user feed.

## Development and testing

Run each command from its service directory:

```powershell
# frontend/
npm run lint
npm run build
npm run preview

# backend/
npm test

# ai-service/ (pytest is a development-only dependency)
python -m pip install pytest
python -m pytest -q
```

`npm run build` writes the static frontend bundle to `frontend/dist/`. The backend test suite uses Node's built-in test runner (`node --test`). The AI service tests are in `ai-service/tests/`; `pytest` is not included in the runtime `requirements.txt`. There is no dedicated frontend unit-test script configured.

## Troubleshooting

| Symptom | Checks |
| --- | --- |
| Backend exits before listening | Confirm MongoDB is running and `MONGODB_URI` is correct. The backend waits for MongoDB before it starts listening; inspect backend terminal output. |
| Frontend reports API/network errors | Confirm the backend is listening on port `4000`; verify `VITE_API_URL` and `FRONTEND_URL`; restart Vite after changing `.env`. |
| AI evaluation says the service is offline | Start Uvicorn from `ai-service/`; verify `VITE_AI_URL` and `http://127.0.0.1:8000/health`. |
| Google sign-in is unavailable or rejects credentials | Configure the same OAuth client ID in frontend `VITE_GOOGLE_CLIENT_ID` and backend `GOOGLE_CLIENT_ID`; check authorized origins in Google Cloud. |
| Email OTP does not arrive | Configure SMTP host, port, user, password, and sender; inspect backend logs and spam folders. |
| Quotes or history are missing | Check internet access and Yahoo Finance availability. Fallback data is not a live quote; retry later and check the returned quote source. |
| Browser reports CORS errors | Use a frontend origin allowed by backend CORS and add any extra browser origin to AI-service `ALLOWED_ORIGINS`. |
| LSTM status reports fallback | PyTorch is optional. Verify `QUANTORA_LSTM_WEIGHTS` points to a compatible checkpoint and matches the 17-feature input shape. |
| AI tests cannot import pytest | Activate the AI virtual environment and install the development-only test runner with `python -m pip install pytest`. |
| A port is already in use | Change backend `PORT`, frontend Vite port settings, or AI Uvicorn `--port`; update the corresponding frontend service URL. |

## Repository structure

```text
.
├── README.md
├── LICENSE
├── package-lock.json
├── frontend/
│   ├── public/
│   │   ├── favicon.svg
│   │   └── icons.svg
│   ├── src/
│   │   ├── App.jsx          # Routes and application providers
│   │   ├── index.css        # Global design tokens and base styles
│   │   ├── components/       # Navbar, live chart, shared UI
│   │   ├── context/          # Authentication context
│   │   ├── pages/            # Home, auth, terminal, AI Lab, portfolio
│   │   ├── services/         # Backend and market API clients
│   │   ├── styles/           # Terminal and app styles
│   │   └── utils/            # Currency, OHLCV, and position P&L helpers
│   ├── package.json
│   └── README.md
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── src/
│   │   ├── config/           # MongoDB connection
│   │   ├── controllers/      # HTTP route handlers
│   │   ├── middleware/       # Authentication
│   │   ├── models/           # User, portfolio, position, order
│   │   ├── paper-trading/    # Order execution, snapshots, bracket exits
│   │   ├── routes/           # Auth, market, and paper APIs
│   │   ├── services/         # Authentication and market data
│   │   ├── utils/            # Shared backend helpers
│   │   └── ws/               # Market tick WebSocket
│   └── test/
└── ai-service/
    ├── app/
    │   ├── features.py       # OHLCV feature construction
    │   ├── indicators.py     # Signals, backtests, portfolio analysis
    │   ├── main.py           # FastAPI routes and CORS
    │   ├── models.py         # Five-model stack and fallbacks
    │   └── schemas.py        # Request/response validation
    ├── requirements.txt
    └── tests/
```

The root contains no `package.json` or root-level npm scripts; use the package manifests inside `frontend/` and `backend/`.

## Security and operational considerations

- Use strong, unique secrets and private database credentials outside local development. Do not expose MongoDB publicly or commit environment files.
- Authenticated backend routes use bearer tokens. Passwords and OTP codes are hashed with `bcryptjs`; JWTs expire after seven days in the current implementation.
- Google OAuth requires matching client IDs and correctly configured authorized origins.
- `VITE_` values are public browser configuration, not secrets. Keep SMTP credentials, JWT secrets, MongoDB URLs, and private OAuth credentials on the server.
- Backend CORS allows the configured `FRONTEND_URL` plus local development origins. FastAPI has its own `ALLOWED_ORIGINS` setting. CORS is not an authentication mechanism.
- The market WebSocket is unauthenticated in the current implementation and carries public market data. Do not treat its messages as private user data.
- Paper account values are stored in MongoDB. Market prices are external and may be stale, delayed, incomplete, or unavailable.
- This repository does not define a production deployment, secret-management, rate-limiting, or monitoring setup. Review those controls before exposing a deployment publicly.
- Quantora AI is paper-trading software. It does not submit brokerage orders or manage real funds.

## Implemented scope and possible future work

### Implemented

- MERN application services plus a separate Python FastAPI quantitative service.
- NSE (`IN`, INR) and US (`US`, USD) paper portfolios with simulated orders and position tracking.
- Yahoo Finance market data, charting, backend market WebSocket, and paper-position bracket checks.
- Five-model signal context with deterministic/statistical fallbacks and an optional externally supplied LSTM checkpoint.
- Auto-Trade paper execution with configurable risk guardrails, historical strategy backtesting, portfolio analysis, and AI Lab diagnostics.

### Not implemented; possible future enhancements

The following are **not part of the current application** and are not delivery commitments:

- A live brokerage integration or any real-order execution.
- A pending-order queue for LIMIT or STOP_LOSS orders; those types currently fill immediately.
- A persisted model-training, model-registry, or scheduled retraining pipeline. Tree estimators currently fit the supplied history per evaluation, and no LSTM checkpoint is bundled.
- A dedicated frontend unit/component test suite; current frontend validation is linting and production builds.

## License

Quantora AI is distributed under the MIT License. See [LICENSE](./LICENSE).
