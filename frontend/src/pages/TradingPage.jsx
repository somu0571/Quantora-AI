import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  fetchQuotes,
  fetchQuoteBySymbol,
  fetchSymbolHistory,
  fetchCompanyOverview,
  searchMarketSymbols,
} from '../services/market.service';
import {
  fetchPaperPortfolios,
  placePaperOrder,
  fetchPaperOrders,
} from '../services/paperTrading.service';
import { formatMoney } from '../utils/currency';
import LivePriceChart from '../components/LivePriceChart';

const WS_URL = 'ws://localhost:4000/ws/market';
const AI_SIGNAL_URL = 'http://127.0.0.1:8000/api/v1/signals/evaluate';
const MAX_TICKS_PER_SYMBOL = 60;
const CURRENCY_SYMBOLS = { INR: '₹', USD: '$' };

function formatCompactMoney(value, currency = 'USD') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  const sym = CURRENCY_SYMBOLS[currency] || '$';
  if (currency === 'INR') {
    const abs = Math.abs(num);
    if (abs >= 1e12) return `${sym}${(num / 1e12).toFixed(2)}L Cr`;
    if (abs >= 1e7) return `${sym}${(num / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `${sym}${(num / 1e5).toFixed(2)} L`;
    return formatMoney(num, currency);
  }
  const abs = Math.abs(num);
  if (abs >= 1e12) return `${sym}${(num / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sym}${(num / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sym}${(num / 1e6).toFixed(2)}M`;
  return formatMoney(num, currency);
}

function formatCompactVolume(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const num = Number(value);
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return String(num);
}

function formatRatio(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return Number(value).toFixed(digits);
}

function formatPct(value, isRatio = false) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const pct = isRatio ? Number(value) * 100 : Number(value);
  return `${pct.toFixed(2)}%`;
}

export default function TradingPage() {
  const { user, isAuthenticated, login, register, logout } = useAuth();

  // Auth form state
  const [authMode, setAuthMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('trader@quantora.ai');
  const [password, setPassword] = useState('password123');
  const [authError, setAuthError] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Market & Watchlist state
  const [market, setMarket] = useState('IN');
  const [quotes, setQuotes] = useState([]);
  const [customSymbols, setCustomSymbols] = useState({ IN: [], US: [] });
  const [portfolios, setPortfolios] = useState([]);
  const [selectedPortfolioId, setSelectedPortfolioId] = useState('');
  const [orders, setOrders] = useState([]);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [priceHistory, setPriceHistory] = useState({});
  const [historyLoading, setHistoryLoading] = useState(false);

  // Symbol Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);

  // Bottom tabs & Company fundamentals state
  const [activeTab, setActiveTab] = useState('positions');
  const [companyOverview, setCompanyOverview] = useState(null);
  const [companyLoading, setCompanyLoading] = useState(false);

  // AI Signal state
  const [aiSignal, setAiSignal] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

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
  const customSymbolsRef = useRef(customSymbols);
  const socketRef = useRef(null);
  const companyCacheRef = useRef(new Map());
  const qtyInputRef = useRef(null);

  useEffect(() => {
    marketRef.current = market;
  }, [market]);

  useEffect(() => {
    customSymbolsRef.current = customSymbols;
  }, [customSymbols]);

  const activePortfolio =
    portfolios.find((p) => (p._id || p.id) === selectedPortfolioId) || portfolios[0] || null;

  const activeQuote = quotes.find((q) => q.symbol === symbol) || null;
  const currency = activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD');
  const currencySymbol = CURRENCY_SYMBOLS[currency] || '$';

  const appendTicksToHistory = useCallback((quoteList, ts) => {
    if (!Array.isArray(quoteList) || quoteList.length === 0) return;
    const label = new Date(ts || Date.now()).toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });

    setPriceHistory((prev) => {
      const next = { ...prev };
      for (const q of quoteList) {
        const numericPrice = Number(q.price);
        if (!q.symbol || Number.isNaN(numericPrice)) continue;
        const existing = next[q.symbol] || [];
        const last = existing[existing.length - 1];
        if (last && last.time === label && Number(last.price) === numericPrice) {
          continue;
        }
        next[q.symbol] = [...existing, { time: label, price: numericPrice }].slice(
          -MAX_TICKS_PER_SYMBOL
        );
      }
      return next;
    });
  }, []);

  const selectSymbol = useCallback((nextSymbol) => {
    setSymbol(nextSymbol);
    setAiSignal(null);
    setAiError('');
  }, []);

  const loadMarketData = useCallback(async () => {
    try {
      const extra = customSymbolsRef.current[market] || [];
      const list = await fetchQuotes(market, extra);
      setQuotes(list);
      if (list.length > 0 && !list.some((q) => q.symbol === symbol)) {
        selectSymbol(list[0].symbol);
      }
    } catch (err) {
      setErrorMessage(err.message);
    }
  }, [market, symbol, selectSymbol]);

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
    const id = setTimeout(() => {
      loadMarketData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadMarketData]);

  useEffect(() => {
    const id = setTimeout(() => {
      loadTradingData();
    }, 0);
    return () => clearTimeout(id);
  }, [loadTradingData]);

  // Load real Yahoo Finance intraday bars & company fundamentals on symbol/market change
  useEffect(() => {
    if (!symbol) return undefined;
    let cancelled = false;

    Promise.resolve().then(() => {
      if (cancelled) return;
      setHistoryLoading(true);
    });

    fetchSymbolHistory(symbol, market, 40)
      .then((bars) => {
        if (cancelled) return;
        if (Array.isArray(bars) && bars.length > 0) {
          setPriceHistory((prev) => ({
            ...prev,
            [symbol]: bars.slice(-MAX_TICKS_PER_SYMBOL),
          }));
        }
      })
      .catch(() => {
        // Keep existing buffered ticks if history endpoint fails temporarily
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    const cacheKey = `${market}:${symbol}`;
    const cachedCompany = companyCacheRef.current.get(cacheKey);
    if (cachedCompany && Date.now() - cachedCompany.ts < 60000) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setCompanyOverview(cachedCompany.data);
        setCompanyLoading(false);
      });
    } else {
      Promise.resolve().then(() => {
        if (!cancelled) setCompanyLoading(true);
      });
      fetchCompanyOverview(symbol, market)
        .then((overview) => {
          if (cancelled) return;
          companyCacheRef.current.set(cacheKey, { data: overview, ts: Date.now() });
          setCompanyOverview(overview);
        })
        .catch(() => {
          if (!cancelled) setCompanyOverview(null);
        })
        .finally(() => {
          if (!cancelled) setCompanyLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [symbol, market]);

  // Debounced symbol search
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return undefined;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await searchMarketSymbols(trimmed, market);
        if (!cancelled) setSearchResults(results);
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 260);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, market]);

  // Live WebSocket stream for real Yahoo Finance quotes and position P&L
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let socket;
    let reconnectTimer;
    let disposed = false;

    function connect() {
      if (disposed) return;
      setWsStatus('connecting');
      socket = new WebSocket(WS_URL);
      socketRef.current = socket;

      socket.onopen = () => {
        if (disposed) return;
        setWsStatus('live');
        for (const m of ['IN', 'US']) {
          const syms = customSymbolsRef.current[m] || [];
          if (syms.length > 0) {
            socket.send(JSON.stringify({ type: 'subscribe', market: m, symbols: syms }));
          }
        }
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
            setQuotes((prevQuotes) => {
              const incomingMap = new Map(activeQuotes.map((q) => [q.symbol, q]));
              const merged = activeQuotes.slice();
              for (const existing of prevQuotes) {
                if (!incomingMap.has(existing.symbol)) {
                  merged.push(existing);
                }
              }
              return merged;
            });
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
                  const marketValue = ltp * qty;
                  const unrealizedPnl = (ltp - avgBuy) * qty;
                  return {
                    ...pos,
                    currentPrice: ltp,
                    marketValue,
                    unrealizedPnl,
                  };
                });
                const positionsValue = updatedPositions.reduce(
                  (sum, item) => sum + (Number(item.marketValue) || 0),
                  0
                );
                return {
                  ...p,
                  positions: updatedPositions,
                  positionsValue,
                  totalEquity: Number(p.cashBalance || 0) + positionsValue,
                };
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
      socketRef.current = null;
      clearTimeout(reconnectTimer);
      if (socket && socket.readyState <= 1) {
        socket.close();
      }
    };
  }, [isAuthenticated, appendTicksToHistory]);

  async function handleSelectSearchResult(item) {
    const targetSym = item.symbol;
    setSearchQuery('');
    setSearchResults([]);

    setCustomSymbols((prev) => {
      const existing = prev[market] || [];
      if (existing.includes(targetSym)) return prev;
      return { ...prev, [market]: [...existing, targetSym] };
    });

    if (socketRef.current && socketRef.current.readyState === 1) {
      socketRef.current.send(
        JSON.stringify({ type: 'subscribe', market, symbols: [targetSym] })
      );
    }

    try {
      const quote = await fetchQuoteBySymbol(item.yahooSymbol || targetSym, market);
      if (quote) {
        setQuotes((prev) => {
          const filtered = prev.filter((q) => q.symbol !== quote.symbol);
          return [quote, ...filtered];
        });
      }
    } catch (err) {
      setErrorMessage(err.message);
    }

    selectSymbol(targetSym);
  }

  async function handleFetchAiSignal(targetSymbol = symbol) {
    setAiError('');
    setAiLoading(true);

    try {
      let series = (priceHistory[targetSymbol] || [])
        .map((pt) => Number(pt.price))
        .filter((n) => !Number.isNaN(n));

      if (series.length < 2) {
        const bars = await fetchSymbolHistory(targetSymbol, market, 40);
        if (Array.isArray(bars) && bars.length > 0) {
          setPriceHistory((prev) => ({
            ...prev,
            [targetSymbol]: bars.slice(-MAX_TICKS_PER_SYMBOL),
          }));
          series = bars.map((pt) => Number(pt.price)).filter((n) => !Number.isNaN(n));
        }
      }

      const targetQuote = quotes.find((q) => q.symbol === targetSymbol);
      const fallbackPrice = Number(targetQuote?.price);
      const prices =
        series.length >= 2
          ? series
          : !Number.isNaN(fallbackPrice)
            ? [fallbackPrice, fallbackPrice]
            : [];

      if (prices.length < 2) {
        throw new Error('Need at least 2 price points to evaluate a signal.');
      }

      const res = await fetch(AI_SIGNAL_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: targetSymbol,
          market,
          prices,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `AI service returned ${res.status}`);
      }

      const data = await res.json();
      setAiSignal(data);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  function handleApplySignal() {
    if (!aiSignal) return;
    if (aiSignal.signal === 'BUY' || aiSignal.signal === 'SELL') {
      setSide(aiSignal.signal);
      setStatusMessage(`Applied ${aiSignal.signal} signal for ${aiSignal.symbol} to order ticket.`);
    }
  }

  function handleQuickOrder(targetSymbol, targetSide, targetQty) {
    selectSymbol(targetSymbol);
    setSide(targetSide);
    if (targetQty !== undefined) {
      setQuantity(String(targetQty));
      setOrderType('MARKET');
    }
    if (qtyInputRef.current) {
      qtyInputRef.current.focus();
    }
  }

  function handleMarketSwitch(nextMarket) {
    if (nextMarket === market) return;
    setMarket(nextMarket);
    setSearchQuery('');
    setSearchResults([]);
    setAiSignal(null);
    setAiError('');
  }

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
          <h2>
            <span className="kite-brand-mark" aria-hidden="true" />
            Quantora Terminal Login
          </h2>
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
            {authError && <div className="banner banner--error">{authError}</div>}
            <button type="submit" className="btn-primary" disabled={authSubmitting}>
              {authSubmitting ? 'Please wait...' : authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const positions = activePortfolio?.positions || [];
  const usedMargin = positions.reduce(
    (sum, p) => sum + (Number(p.quantity) || 0) * (Number(p.avgBuyPrice) || 0),
    0
  );
  const totalUnrealizedPnl = positions.reduce(
    (sum, p) => sum + (Number(p.unrealizedPnl) || 0),
    0
  );

  const effectiveOrderPrice =
    orderType === 'MARKET'
      ? Number(activeQuote?.price || 0)
      : Number(limitPrice || activeQuote?.price || 0);
  const estimatedValue = (Number(quantity) || 0) * (Number.isFinite(effectiveOrderPrice) ? effectiveOrderPrice : 0);

  const activeChange = Number(activeQuote?.change ?? 0);
  const activeChangePct = Number(activeQuote?.changePercent ?? 0);
  const activePositive = activeChange >= 0;

  return (
    <div className="quantora-terminal">
      {/* Top Navbar (48px) */}
      <header className="kite-navbar">
        <div className="kite-nav-left">
          <div className="kite-ticker-pill tabular-nums">
            <span className="kite-ticker-sym">{symbol}</span>
            <span className={`kite-ticker-ltp ${activePositive ? 'pnl-positive' : 'pnl-negative'}`}>
              {activeQuote ? formatMoney(activeQuote.price, activeQuote.currency) : '—'}
            </span>
            {activeQuote && (
              <span className={activePositive ? 'pnl-positive' : 'pnl-negative'}>
                {activeChangePct >= 0 ? '+' : ''}
                {activeChangePct.toFixed(2)}%
              </span>
            )}
          </div>

          <div className="kite-seg-toggle" role="group" aria-label="Market selector">
            <button
              type="button"
              className={market === 'IN' ? 'is-active' : ''}
              onClick={() => handleMarketSwitch('IN')}
            >
              IN (NSE)
            </button>
            <button
              type="button"
              className={market === 'US' ? 'is-active' : ''}
              onClick={() => handleMarketSwitch('US')}
            >
              US (NASDAQ)
            </button>
          </div>
        </div>

        <div className="kite-nav-right">
          <div className="kite-brand">
            <span className="kite-brand-mark" aria-hidden="true" />
            <span>Quantora</span>
          </div>
          <span className={`feed-badge feed-badge--${wsStatus}`}>{wsStatus}</span>
          <button
            type="button"
            onClick={() => {
              loadMarketData();
              loadTradingData();
            }}
          >
            Refresh
          </button>
          <span className="kite-user-chip">{user?.name || user?.email}</span>
          <button type="button" onClick={logout}>
            Logout
          </button>
        </div>
      </header>

      {/* Split-Pane Workstation */}
      <div className="kite-shell">
        {/* Left Pinned Marketwatch Sidebar (340px) */}
        <aside className="kite-sidebar">
          <div className="kite-search-box">
            <div className="kite-search-input-wrap">
              <input
                type="text"
                placeholder="Search eg: infy, reliance, nvda..."
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (!val.trim()) {
                    setSearchResults([]);
                    setSearching(false);
                  }
                }}
                aria-label="Search marketwatch symbols"
              />
              {searchQuery && (
                <button
                  type="button"
                  className="kite-search-clear"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            {searchQuery.trim() && (
              <div className="kite-search-dropdown">
                {searching ? (
                  <div className="kite-search-empty">Searching Yahoo Finance…</div>
                ) : searchResults.length === 0 ? (
                  <div className="kite-search-empty">No matching {market} symbols found.</div>
                ) : (
                  searchResults.map((item) => (
                    <div
                      key={item.yahooSymbol}
                      className="kite-search-item"
                      onClick={() => handleSelectSearchResult(item)}
                    >
                      <div className="kite-search-item-info">
                        <span className="kite-search-item-sym">
                          {item.symbol}
                          <span className="kite-exch-tag">{item.exchange}</span>
                        </span>
                        <span className="kite-search-item-name">{item.name}</span>
                      </div>
                      <button type="button" className="mw-btn">
                        + Add
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="kite-watchlist-header">
            <span>Marketwatch ({market})</span>
            <span className="tabular-nums">{quotes.length} instruments</span>
          </div>

          <div className="kite-watchlist">
            {quotes.map((q) => {
              const chgPct = Number(q.changePercent ?? 0);
              const isPos = chgPct >= 0;
              const isSelected = q.symbol === symbol;

              return (
                <div
                  key={q.symbol}
                  className={`mw-row ${isSelected ? 'is-selected' : ''}`}
                  onClick={() => selectSymbol(q.symbol)}
                >
                  <div className="mw-row-left">
                    <span className="mw-symbol">{q.symbol}</span>
                    <span className="mw-exchange">
                      {q.exchange || (market === 'IN' ? 'NSE' : 'NASDAQ')}
                    </span>
                  </div>

                  <div className="mw-row-right tabular-nums">
                    <span className={`mw-change ${isPos ? 'pnl-positive' : 'pnl-negative'}`}>
                      {isPos ? '+' : ''}
                      {chgPct.toFixed(2)}%
                    </span>
                    <span className={`mw-ltp ${isPos ? 'pnl-positive' : 'pnl-negative'}`}>
                      {formatMoney(q.price, q.currency)}
                    </span>
                  </div>

                  <div className="mw-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="mw-btn mw-btn-buy"
                      title={`Buy ${q.symbol}`}
                      onClick={() => handleQuickOrder(q.symbol, 'BUY')}
                    >
                      B
                    </button>
                    <button
                      type="button"
                      className="mw-btn mw-btn-sell"
                      title={`Sell ${q.symbol}`}
                      onClick={() => handleQuickOrder(q.symbol, 'SELL')}
                    >
                      S
                    </button>
                    <button
                      type="button"
                      className="mw-btn"
                      title={`Chart ${q.symbol}`}
                      onClick={() => selectSymbol(q.symbol)}
                    >
                      Chart
                    </button>
                    <button
                      type="button"
                      className="mw-btn mw-btn-ai"
                      title={`AI Signal for ${q.symbol}`}
                      onClick={() => {
                        selectSymbol(q.symbol);
                        handleFetchAiSignal(q.symbol);
                      }}
                    >
                      AI
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right Main Workspace */}
        <main className="kite-main">
          {/* Compact Margin & Equity Strip */}
          <section className="kite-margin-strip tabular-nums">
            <div className="kite-margin-cell">
              <span className="kite-margin-label">Available Cash</span>
              <span className="kite-margin-val">
                {activePortfolio ? formatMoney(activePortfolio.cashBalance, currency) : '—'}
              </span>
            </div>
            <div className="kite-margin-cell">
              <span className="kite-margin-label">Used Margin</span>
              <span className="kite-margin-val">
                {activePortfolio ? formatMoney(usedMargin, currency) : '—'}
              </span>
            </div>
            <div className="kite-margin-cell">
              <span className="kite-margin-label">Total Equity</span>
              <span className="kite-margin-val">
                {activePortfolio ? formatMoney(activePortfolio.totalEquity, currency) : '—'}
              </span>
            </div>
            <div className="kite-margin-cell">
              <span className="kite-margin-label">Unrealized P&amp;L</span>
              <span
                className={`kite-margin-val ${
                  totalUnrealizedPnl >= 0 ? 'pnl-positive' : 'pnl-negative'
                }`}
              >
                {activePortfolio
                  ? `${totalUnrealizedPnl >= 0 ? '+' : ''}${formatMoney(totalUnrealizedPnl, currency)}`
                  : '—'}
              </span>
            </div>
          </section>

          {statusMessage && (
            <div className="banner banner--success">
              <span>{statusMessage}</span>
              <button
                type="button"
                className="banner-dismiss"
                onClick={() => setStatusMessage('')}
              >
                ×
              </button>
            </div>
          )}
          {errorMessage && (
            <div className="banner banner--error">
              <span>{errorMessage}</span>
              <button
                type="button"
                className="banner-dismiss"
                onClick={() => setErrorMessage('')}
              >
                ×
              </button>
            </div>
          )}

          {/* Primary Chart + Inline Technical Study Bar */}
          <section className="kite-chart-section">
            <div className="kite-stock-header">
              <div className="kite-stock-identity">
                <span className="kite-stock-symbol">{symbol}</span>
                <span className="kite-exch-tag">
                  {activeQuote?.exchange || companyOverview?.exchange || (market === 'IN' ? 'NSE' : 'NASDAQ')}
                </span>
                <span className="kite-stock-name">
                  {activeQuote?.name || companyOverview?.name || ''}
                </span>
              </div>

              <div className="kite-stock-metrics tabular-nums">
                <span className={`kite-stock-ltp ${activePositive ? 'pnl-positive' : 'pnl-negative'}`}>
                  {activeQuote ? formatMoney(activeQuote.price, activeQuote.currency) : '—'}
                </span>
                {activeQuote && (
                  <span className={activePositive ? 'pnl-positive' : 'pnl-negative'}>
                    {activeChange >= 0 ? '+' : ''}
                    {activeChange.toFixed(2)} ({activeChangePct >= 0 ? '+' : ''}
                    {activeChangePct.toFixed(2)}%)
                  </span>
                )}
                <span className="kite-day-hl">
                  H:{' '}
                  {activeQuote?.dayHigh != null
                    ? formatMoney(activeQuote.dayHigh, currency)
                    : '—'}{' '}
                  · L:{' '}
                  {activeQuote?.dayLow != null
                    ? formatMoney(activeQuote.dayLow, currency)
                    : '—'}
                </span>
              </div>
            </div>

            {/* Inline AI Signal Technical Study Bar */}
            <div className="kite-study-bar">
              <div className="kite-study-left">
                <span className="kite-study-title">AI Study · SMA/RSI</span>
                <button
                  type="button"
                  onClick={() => handleFetchAiSignal(symbol)}
                  disabled={aiLoading}
                >
                  {aiLoading ? 'Evaluating…' : 'Evaluate'}
                </button>

                {aiError && <span className="pnl-negative">{aiError}</span>}

                {aiSignal && (
                  <>
                    <span className={`kite-signal-badge kite-signal-badge--${aiSignal.signal}`}>
                      {aiSignal.signal}
                    </span>
                    <span className="kite-study-metric tabular-nums">
                      Conf: <strong>{Math.round((aiSignal.confidence || 0) * 100)}%</strong>
                    </span>
                    <span className="kite-study-metric tabular-nums">
                      SMA(5): <strong>{aiSignal.indicators?.smaShort ?? '—'}</strong>
                    </span>
                    <span className="kite-study-metric tabular-nums">
                      SMA(15): <strong>{aiSignal.indicators?.smaLong ?? '—'}</strong>
                    </span>
                    <span className="kite-study-metric tabular-nums">
                      RSI(14): <strong>{aiSignal.indicators?.rsi14 ?? '—'}</strong>
                    </span>
                  </>
                )}
              </div>

              <div className="kite-study-right">
                {aiSignal?.rationale?.[0] && (
                  <span className="kite-study-rationale" title={aiSignal.rationale.join(' · ')}>
                    {aiSignal.rationale[0]}
                  </span>
                )}
                {aiSignal && (aiSignal.signal === 'BUY' || aiSignal.signal === 'SELL') && (
                  <button type="button" className="btn-primary" onClick={handleApplySignal}>
                    Apply {aiSignal.signal}
                  </button>
                )}
              </div>
            </div>

            <LivePriceChart
              symbol={symbol}
              market={market}
              history={priceHistory[symbol] || []}
              currencySymbol={currencySymbol}
              loading={historyLoading}
            />
          </section>

          {/* Bottom Workspace Grid: Tabbed Panel + Docked Order Window */}
          <div className="kite-bottom-grid">
            {/* Left/Center Tabbed Panel */}
            <section className="kite-tabs-panel">
              <div className="kite-tabs-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'positions'}
                  className={`kite-tab-btn ${activeTab === 'positions' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('positions')}
                >
                  Positions ({positions.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'orders'}
                  className={`kite-tab-btn ${activeTab === 'orders' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('orders')}
                >
                  Orders ({orders.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'fundamentals'}
                  className={`kite-tab-btn ${activeTab === 'fundamentals' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('fundamentals')}
                >
                  Fundamentals
                </button>
              </div>

              <div className="kite-tab-content">
                {activeTab === 'positions' && (
                  !positions.length ? (
                    <div className="kite-empty-pane">No open positions in {market} paper portfolio.</div>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Instrument</th>
                            <th>Qty</th>
                            <th>Avg. Cost</th>
                            <th>LTP</th>
                            <th>Unrealized P&amp;L</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {positions.map((pos) => (
                            <tr key={pos._id || pos.symbol}>
                              <td>
                                <strong>{pos.symbol}</strong>
                              </td>
                              <td>{pos.quantity}</td>
                              <td>{formatMoney(pos.avgBuyPrice, currency)}</td>
                              <td>{formatMoney(pos.currentPrice, currency)}</td>
                              <td className={pos.unrealizedPnl >= 0 ? 'pnl-positive' : 'pnl-negative'}>
                                {pos.unrealizedPnl >= 0 ? '+' : ''}
                                {formatMoney(pos.unrealizedPnl, currency)}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="mw-btn mw-btn-sell"
                                  onClick={() => handleQuickOrder(pos.symbol, 'SELL', pos.quantity)}
                                >
                                  Exit
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {activeTab === 'orders' && (
                  orders.length === 0 ? (
                    <div className="kite-empty-pane">No orders placed yet.</div>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Instrument</th>
                            <th>Side</th>
                            <th>Type</th>
                            <th>Qty</th>
                            <th>Filled Price</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {orders.slice(0, 20).map((ord) => (
                            <tr key={ord._id}>
                              <td>
                                <strong>{ord.symbol}</strong>
                              </td>
                              <td>
                                <span className={`kite-side-tag kite-side-tag--${ord.side}`}>
                                  {ord.side}
                                </span>
                              </td>
                              <td>{ord.type || 'MARKET'}</td>
                              <td>{ord.quantity}</td>
                              <td>{formatMoney(ord.filledPrice || ord.price, currency)}</td>
                              <td>
                                <span className="kite-status-tag">{ord.status}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )
                )}

                {activeTab === 'fundamentals' && (
                  companyLoading && !companyOverview ? (
                    <div className="kite-empty-pane">Loading Yahoo Finance fundamentals for {symbol}…</div>
                  ) : !companyOverview ? (
                    <div className="kite-empty-pane">Company fundamentals unavailable for {symbol}.</div>
                  ) : (
                    <div className="kite-fundamentals">
                      <div className="kite-fund-head">
                        <div>
                          <strong>{companyOverview.name}</strong>{' '}
                          <span className="kite-exch-tag">{companyOverview.yahooSymbol}</span>
                        </div>
                        <div className="kite-fund-tags">
                          <span>Sector: {companyOverview.profile?.sector || '—'}</span>
                          <span>Industry: {companyOverview.profile?.industry || '—'}</span>
                          <span>
                            Employees:{' '}
                            {companyOverview.profile?.fullTimeEmployees != null
                              ? companyOverview.profile.fullTimeEmployees.toLocaleString()
                              : '—'}
                          </span>
                          {companyOverview.profile?.website && (
                            <a
                              href={companyOverview.profile.website}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Website
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="kite-fund-sections tabular-nums">
                        <div className="kite-fund-group">
                          <div className="kite-fund-group-title">Price &amp; Volume</div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Open</span>
                            <span className="kite-fund-v">
                              {companyOverview.priceRange?.open != null
                                ? formatMoney(companyOverview.priceRange.open, currency)
                                : '—'}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Prev Close</span>
                            <span className="kite-fund-v">
                              {companyOverview.priceRange?.previousClose != null
                                ? formatMoney(companyOverview.priceRange.previousClose, currency)
                                : '—'}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Day Range</span>
                            <span className="kite-fund-v">
                              {companyOverview.priceRange?.dayLow != null &&
                              companyOverview.priceRange?.dayHigh != null
                                ? `${formatMoney(companyOverview.priceRange.dayLow, currency)} – ${formatMoney(companyOverview.priceRange.dayHigh, currency)}`
                                : '—'}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">52W Range</span>
                            <span className="kite-fund-v">
                              {companyOverview.priceRange?.week52Low != null &&
                              companyOverview.priceRange?.week52High != null
                                ? `${formatMoney(companyOverview.priceRange.week52Low, currency)} – ${formatMoney(companyOverview.priceRange.week52High, currency)}`
                                : '—'}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Volume / 3M Avg</span>
                            <span className="kite-fund-v">
                              {formatCompactVolume(companyOverview.priceRange?.volume)} /{' '}
                              {formatCompactVolume(companyOverview.priceRange?.avgVolume3M)}
                            </span>
                          </div>
                        </div>

                        <div className="kite-fund-group">
                          <div className="kite-fund-group-title">Valuation</div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Market Cap</span>
                            <span className="kite-fund-v">
                              {formatCompactMoney(companyOverview.valuation?.marketCap, currency)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Enterprise Value</span>
                            <span className="kite-fund-v">
                              {formatCompactMoney(companyOverview.valuation?.enterpriseValue, currency)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Trailing / Fwd P/E</span>
                            <span className="kite-fund-v">
                              {formatRatio(companyOverview.valuation?.trailingPE)} /{' '}
                              {formatRatio(companyOverview.valuation?.forwardPE)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">P/B · PEG</span>
                            <span className="kite-fund-v">
                              {formatRatio(companyOverview.valuation?.priceToBook)} ·{' '}
                              {formatRatio(companyOverview.valuation?.pegRatio)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Div Yield · Beta</span>
                            <span className="kite-fund-v">
                              {formatPct(companyOverview.valuation?.dividendYield, true)} ·{' '}
                              {formatRatio(companyOverview.valuation?.beta)}
                            </span>
                          </div>
                        </div>

                        <div className="kite-fund-group">
                          <div className="kite-fund-group-title">Financials &amp; Analyst</div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Revenue / Growth</span>
                            <span className="kite-fund-v">
                              {formatCompactMoney(companyOverview.financials?.totalRevenue, currency)} ·{' '}
                              {formatPct(companyOverview.financials?.revenueGrowth, true)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Profit Margin · ROE</span>
                            <span className="kite-fund-v">
                              {formatPct(companyOverview.financials?.profitMargins, true)} ·{' '}
                              {formatPct(companyOverview.financials?.returnOnEquity, true)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Debt / Equity</span>
                            <span className="kite-fund-v">
                              {formatRatio(companyOverview.financials?.debtToEquity)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Free Cash Flow</span>
                            <span className="kite-fund-v">
                              {formatCompactMoney(companyOverview.financials?.freeCashflow, currency)}
                            </span>
                          </div>
                          <div className="kite-fund-kv">
                            <span className="kite-fund-k">Analyst Target</span>
                            <span className="kite-fund-v">
                              {companyOverview.financials?.targetMeanPrice != null
                                ? formatMoney(companyOverview.financials.targetMeanPrice, currency)
                                : '—'}{' '}
                              (
                              {companyOverview.financials?.recommendationKey
                                ? companyOverview.financials.recommendationKey.toUpperCase()
                                : '—'}
                              {companyOverview.financials?.numberOfAnalystOpinions != null
                                ? ` · ${companyOverview.financials.numberOfAnalystOpinions}`
                                : ''}
                              )
                            </span>
                          </div>
                        </div>
                      </div>

                      {companyOverview.profile?.summary && (
                        <div className="kite-fund-summary">{companyOverview.profile.summary}</div>
                      )}
                    </div>
                  )
                )}
              </div>
            </section>

            {/* Right Docked Kite Order Window */}
            <aside className="kite-order-window">
              <div className={`kite-order-header kite-order-header--${side}`}>
                <div className="kite-order-title">
                  <strong>
                    {side === 'BUY' ? 'Buy' : 'Sell'} {symbol}
                  </strong>
                  <span>
                    {market === 'IN' ? 'NSE' : 'NASDAQ'} ·{' '}
                    {activeQuote ? formatMoney(activeQuote.price, currency) : '—'}
                  </span>
                </div>
                <div className="kite-side-switch" role="group" aria-label="Order side">
                  <button
                    type="button"
                    className={side === 'BUY' ? 'is-active' : ''}
                    onClick={() => setSide('BUY')}
                  >
                    BUY
                  </button>
                  <button
                    type="button"
                    className={side === 'SELL' ? 'is-active' : ''}
                    onClick={() => setSide('SELL')}
                  >
                    SELL
                  </button>
                </div>
              </div>

              <form onSubmit={handleOrderSubmit} className="order-form">
                <label>
                  Symbol
                  <input
                    type="text"
                    value={symbol}
                    onChange={(e) => selectSymbol(e.target.value.toUpperCase())}
                    required
                  />
                </label>

                <div className="kite-form-row">
                  <label>
                    Qty
                    <input
                      ref={qtyInputRef}
                      type="number"
                      step="any"
                      min="0.000001"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      required
                    />
                  </label>

                  <label>
                    Price ({currency})
                    {orderType === 'MARKET' ? (
                      <input
                        type="text"
                        value={
                          activeQuote ? Number(activeQuote.price).toFixed(2) : 'Market'
                        }
                        disabled
                      />
                    ) : (
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        placeholder={activeQuote ? Number(activeQuote.price).toFixed(2) : '0.00'}
                        value={limitPrice}
                        onChange={(e) => setLimitPrice(e.target.value)}
                        required
                      />
                    )}
                  </label>
                </div>

                <div>
                  <span
                    style={{
                      display: 'block',
                      fontSize: '11px',
                      color: 'var(--kite-muted)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.03em',
                      marginBottom: '4px',
                    }}
                  >
                    Order Type
                  </span>
                  <div className="kite-type-pills" role="group" aria-label="Order type">
                    {['MARKET', 'LIMIT', 'STOP_LOSS'].map((typeOption) => (
                      <button
                        key={typeOption}
                        type="button"
                        className={orderType === typeOption ? 'is-active' : ''}
                        onClick={() => setOrderType(typeOption)}
                      >
                        {typeOption === 'STOP_LOSS' ? 'SL' : typeOption}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="kite-order-estimate tabular-nums">
                  <div className="kite-est-line">
                    <span>Margin Required</span>
                    <strong>{formatMoney(estimatedValue, currency)}</strong>
                  </div>
                  <div className="kite-est-line">
                    <span>Available Cash</span>
                    <strong>
                      {activePortfolio ? formatMoney(activePortfolio.cashBalance, currency) : '—'}
                    </strong>
                  </div>
                </div>

                <button
                  type="submit"
                  className={`kite-submit-btn kite-submit-btn--${side}`}
                  disabled={placingOrder}
                >
                  {placingOrder
                    ? 'Executing…'
                    : `${side === 'BUY' ? 'Buy' : 'Sell'} ${symbol}`}
                </button>
              </form>
            </aside>
          </div>
        </main>
      </div>
    </div>
  );
}
