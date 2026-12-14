import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchQuotes } from '../services/market.service';
import {
  fetchPaperPortfolios,
  placePaperOrder,
  fetchPaperOrders,
} from '../services/paperTrading.service';
import { formatMoney } from '../utils/currency';
import LivePriceChart from '../components/LivePriceChart';

const WS_URL = 'ws://localhost:4000/ws/market';
const MAX_TICKS_PER_SYMBOL = 60;
const CURRENCY_SYMBOLS = { INR: '₹', USD: '$' };

export default function TradingPage() {
  const { user, isAuthenticated, login, register, logout } = useAuth();

  // Auth form state when not logged in
  const [authMode, setAuthMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('trader@quantora.ai');
  const [password, setPassword] = useState('password123');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Trading terminal state
  const [market, setMarket] = useState('IN');
  const [quotes, setQuotes] = useState([]);
  const [portfolios, setPortfolios] = useState([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState('');
  const [orders, setOrders] = useState([]);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [priceHistory, setPriceHistory] = useState({});

  // Order ticket state
  const [symbol, setSymbol] = useState('RELIANCE');
  const [side, setSide] = useState('BUY');
  const [orderType, setOrderType] = useState('MARKET');
  const [quantity, setQuantity] = useState('10');
  const [limitPrice, setLimitPrice] = useState('');

  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);

  const marketRef = useRef(market);
  marketRef.current = market;

  const activePortfolio =
    portfolios.find((p) => (p._id || p.id) === selectedPortfolioId) || portfolios[0] || null;

  const appendTicksToHistory = useCallback((quoteList, ts) => {
    if (!Array.isArray(quoteList) || quoteList.length === 0) return;
    const label = new Date(ts || Date.now()).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    setPriceHistory((prev) => {
      const next = { ...prev };
      for (const q of quoteList) {
        const numericPrice = Number(q.price);
        if (!q.symbol || Number.isNaN(numericPrice)) continue;
        const existing = next[q.symbol] || [];
        next[q.symbol] = [...existing, { time: label, price: numericPrice }].slice(
          -MAX_TICKS_PER_SYMBOL
        );
      }
      return next;
    });
  }, []);

  const loadMarketData = useCallback(async () => {
    try {
      const list = await fetchQuotes(market);
      setQuotes(list);
      appendTicksToHistory(list, Date.now());
      if (list.length > 0 && !list.some((q) => q.symbol === symbol)) {
        setSymbol(list[0].symbol);
      }
    } catch (err) {
      setErrorMessage(err.message);
    }
  }, [market, symbol, appendTicksToHistory]);

  const loadTradingData = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const pList = await fetchPaperPortfolios();
      setPortfolios(pList);

      const matchingPortfolio =
        pList.find((p) => p.market === market) || pList[0] || null;
      const activeId = matchingPortfolio ? matchingPortfolio._id || matchingPortfolio.id : '';
      setSelectedPortfolioId(activeId);

      const oList = await fetchPaperOrders(activeId);
      setOrders(oList);
    } catch (err) {
      setErrorMessage(err.message);
    }
  }, [isAuthenticated, market]);

  useEffect(() => {
    loadMarketData();
  }, [loadMarketData]);

  useEffect(() => {
    loadTradingData();
  }, [loadTradingData]);

  // Live WebSocket stream for quotes and open-position unrealized P&L
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let socket;
    let reconnectTimer;
    let disposed = false;

    function connect() {
      if (disposed) return;
      setWsStatus('connecting');
      socket = new WebSocket(WS_URL);

      socket.onopen = () => {
        if (!disposed) setWsStatus('live');
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type !== 'ticks' || !msg.quotes) return;

          const activeQuotes = msg.quotes[marketRef.current] || [];
          const allQuotes = [
            ...(msg.quotes.IN || []),
            ...(msg.quotes.US || []),
          ];

          if (activeQuotes.length > 0) {
            setQuotes(activeQuotes);
            appendTicksToHistory(activeQuotes, msg.ts);
          }

          if (allQuotes.length > 0) {
            const priceMap = new Map(
              allQuotes.map((q) => [q.symbol, Number(q.price)])
            );

            setPortfolios((prevPortfolios) =>
              prevPortfolios.map((p) => {
                if (!Array.isArray(p.positions) || p.positions.length === 0) {
                  return p;
                }
                const updatedPositions = p.positions.map((pos) => {
                  const ltp = priceMap.get(pos.symbol);
                  if (typeof ltp !== 'number' || Number.isNaN(ltp)) return pos;
                  const qty = Number(pos.quantity) || 0;
                  const avgBuy = Number(pos.avgBuyPrice) || 0;
                  const unrealizedPnl = (ltp - avgBuy) * qty;
                  return {
                    ...pos,
                    currentPrice: ltp,
                    unrealizedPnl,
                  };
                });
                return { ...p, positions: updatedPositions };
              })
            );
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      socket.onclose = () => {
        if (disposed) return;
        setWsStatus('disconnected');
        reconnectTimer = setTimeout(connect, 2500);
      };

      socket.onerror = () => {
        if (!disposed) setWsStatus('disconnected');
      };
    }

    connect();

    return () => {
      disposed = true;
      clearTimeout(reconnectTimer);
      if (socket && socket.readyState <= 1) {
        socket.close();
      }
    };
  }, [isAuthenticated, appendTicksToHistory]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError('');
    setAuthSubmitting(true);
    try {
      if (authMode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleOrderSubmit(e) {
    e.preventDefault();
    setStatusMessage('');
    setErrorMessage('');

    const portfolioId = activePortfolio?._id || activePortfolio?.id;
    if (!portfolioId) {
      setErrorMessage('No paper portfolio available for this market.');
      return;
    }

    setPlacingOrder(true);
    try {
      const payload = {
        portfolioId,
        symbol,
        side,
        type: orderType,
        quantity: Number(quantity),
        ...(orderType !== 'MARKET' && limitPrice ? { price: Number(limitPrice) } : {}),
      };

      const res = await placePaperOrder(payload);
      setStatusMessage(
        `${res.order.side} ${res.order.quantity} ${res.order.symbol} @ ${formatMoney(
          res.order.filledPrice,
          activePortfolio.currency
        )} (${res.order.status})`
      );

      await Promise.all([loadTradingData(), loadMarketData()]);
    } catch (err) {
      setErrorMessage(err.message);
    } finally {
      setPlacingOrder(false);
    }
  }

  if (!isAuthenticated) {
    return (
      <div className="quantora-terminal">
        <div className="auth-card">
          <h2>Quantora AI — Terminal Login</h2>
          <div className="auth-tabs">
            <button
              type="button"
              className={authMode === 'login' ? 'is-active' : ''}
              onClick={() => setAuthMode('login')}
            >
              Login
            </button>
            <button
              type="button"
              className={authMode === 'register' ? 'is-active' : ''}
              onClick={() => setAuthMode('register')}
            >
              Register
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="auth-form">
            {authMode === 'register' && (
              <input
                type="text"
                placeholder="Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            )}
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="Password (min 8 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {authError && <p className="banner banner--error">{authError}</p>}
            <button type="submit" className="btn-primary" disabled={authSubmitting}>
              {authSubmitting ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const activeQuote = quotes.find((q) => q.symbol === symbol);
  const currency = activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD');
  const currencySymbol = CURRENCY_SYMBOLS[currency] || '$';

  return (
    <div className="quantora-terminal">
      <header className="terminal-header">
        <div>
          <h1 className="terminal-title">Quantora AI — Paper Terminal</h1>
          <div className="terminal-subtitle">
            <span>
              Signed in as {user?.name} ({user?.email})
            </span>
            <span className={`feed-badge feed-badge--${wsStatus}`}>
              {wsStatus.toUpperCase()}
            </span>
          </div>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className={market === 'IN' ? 'is-active' : ''}
            onClick={() => setMarket('IN')}
          >
            India (NSE/INR)
          </button>
          <button
            type="button"
            className={market === 'US' ? 'is-active' : ''}
            onClick={() => setMarket('US')}
          >
            US (USD)
          </button>
          <button
            type="button"
            onClick={() => {
              loadMarketData();
              loadTradingData();
            }}
          >
            Refresh
          </button>
          <button type="button" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      {statusMessage && (
        <div className="banner banner--success">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="banner banner--error">
          {errorMessage}
        </div>
      )}

      {/* Portfolio Summary */}
      {activePortfolio && (
        <section className="kpi-grid">
          <div className="kpi-card">
            <small>Portfolio</small>
            <div className="kpi-value">
              {activePortfolio.name} <span className="kpi-meta">({activePortfolio.mode})</span>
            </div>
          </div>
          <div className="kpi-card">
            <small>Available Cash</small>
            <div className="kpi-value tabular-nums">
              {formatMoney(activePortfolio.cashBalance, currency)}
            </div>
          </div>
          <div className="kpi-card">
            <small>Total Equity</small>
            <div className="kpi-value tabular-nums">
              {formatMoney(activePortfolio.totalEquity, currency)}
            </div>
          </div>
        </section>
      )}

      <div className="workspace-grid">
        {/* Left: Chart + Quotes + Positions + Orders */}
        <div className="workspace-main">
          <LivePriceChart
            symbol={symbol}
            market={market}
            history={priceHistory[symbol] || []}
            currencySymbol={currencySymbol}
          />

          <section className="panel">
            <h3>Market Quotes ({market})</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Name</th>
                    <th>Price</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {quotes.map((q) => (
                    <tr key={q.symbol}>
                      <td><strong>{q.symbol}</strong></td>
                      <td>{q.name}</td>
                      <td>{formatMoney(q.price, q.currency)}</td>
                      <td>
                        <button
                          type="button"
                          className={q.symbol === symbol ? 'is-active' : ''}
                          onClick={() => setSymbol(q.symbol)}
                        >
                          Select
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h3>Open Positions</h3>
            {!activePortfolio?.positions?.length ? (
              <p className="empty-state">No open positions in this portfolio.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>Qty</th>
                      <th>Avg Buy</th>
                      <th>LTP</th>
                      <th>Unrealized P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePortfolio.positions.map((pos) => (
                      <tr key={pos._id || pos.symbol}>
                        <td><strong>{pos.symbol}</strong></td>
                        <td>{pos.quantity}</td>
                        <td>{formatMoney(pos.avgBuyPrice, currency)}</td>
                        <td>{formatMoney(pos.currentPrice, currency)}</td>
                        <td className={pos.unrealizedPnl >= 0 ? 'pnl-positive' : 'pnl-negative'}>
                          {formatMoney(pos.unrealizedPnl, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Recent Orders</h3>
            {orders.length === 0 ? (
              <p className="empty-state">No orders placed yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th>Side</th>
                      <th>Qty</th>
                      <th>Filled Price</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.slice(0, 10).map((ord) => (
                      <tr key={ord._id}>
                        <td><strong>{ord.symbol}</strong></td>
                        <td>{ord.side}</td>
                        <td>{ord.quantity}</td>
                        <td>{formatMoney(ord.filledPrice || ord.price, currency)}</td>
                        <td>{ord.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* Right: Order Ticket */}
        <section className="panel ticket-panel">
          <h3>Paper Order Ticket</h3>
          <form onSubmit={handleOrderSubmit} className="order-form">
            <label>
              Symbol
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                required
              />
            </label>

            {activeQuote && (
              <div className="indicative-price">
                Indicative Price: <strong>{formatMoney(activeQuote.price, activeQuote.currency)}</strong>
              </div>
            )}

            <label>
              Side
              <select
                value={side}
                onChange={(e) => setSide(e.target.value)}
              >
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
            </label>

            <label>
              Order Type
              <select
                value={orderType}
                onChange={(e) => setOrderType(e.target.value)}
              >
                <option value="MARKET">MARKET</option>
                <option value="LIMIT">LIMIT</option>
                <option value="STOP_LOSS">STOP_LOSS</option>
              </select>
            </label>

            <label>
              Quantity
              <input
                type="number"
                step="any"
                min="0.000001"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </label>

            {orderType !== 'MARKET' && (
              <label>
                Target Price ({currency})
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  required
                />
              </label>
            )}

            <button type="submit" className="btn-primary" disabled={placingOrder}>
              {placingOrder ? 'Executing...' : `Submit ${side} Order`}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}