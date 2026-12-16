import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchQuotes, fetchSymbolHistory, fetchCompanyOverview, searchMarketSymbols } from '../services/market.service';
import { fetchPaperPortfolios, placePaperOrder, fetchPaperOrders } from '../services/paperTrading.service';
import LivePriceChart from '../components/LivePriceChart';
import Navbar from '../components/Navbar';
import { getStoredToken, isUnauthorizedError } from '../services/api';
import { formatMoney, pnlColorClass } from '../utils/currency';
import { getPositionLtp, getPositionMarketValue, getPositionPnl } from '../utils/positionPnl';
import { normalizeOhlcvCandles } from '../utils/ohlcv';

const AI_BASE = import.meta.env.VITE_AI_URL ?? (import.meta.env.PROD ? '' : 'http://127.0.0.1:8000');
const WS_BASE = (import.meta.env.VITE_WS_URL
  || (import.meta.env.PROD ? window.location.origin.replace(/^http/, 'ws') : 'ws://localhost:4000')).replace(/\/$/, '');
const AI_OFFLINE_MESSAGE = 'AI Engine offline — run: python -m uvicorn app.main:app --reload --port 8000';
const EMPTY_POSITIONS = [];

function getTimestamp() {
  return new Date().toLocaleTimeString('en-GB', { hour12: false });
}

function getLocalDateKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function getCurrency(market) {
  return market === 'IN' ? 'INR' : 'USD';
}

function formatOptionalMoney(value, currency) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? formatMoney(price, currency) : '—';
}

function quoteToPrices(bars) {
  return bars
    .map((bar) => Number(bar.close))
    .filter((close) => Number.isFinite(close) && close > 0);
}

function getOrderErrorMessage(error) {
  return error?.response?.data?.message
    || error?.response?.data?.error
    || error?.message
    || 'Order could not be placed.';
}

function getDefaultLongBrackets(entryPrice, atrValue) {
  const atr = Number(atrValue);
  const spread = Math.min(
    Math.max(Number.isFinite(atr) && atr > 0 ? atr * 1.5 : entryPrice * 0.004, 0.01),
    entryPrice * 0.5
  );
  return {
    stopLoss: Number((entryPrice - spread).toFixed(8)),
    target: Number((entryPrice + spread * 1.5).toFixed(8)),
  };
}

function announcePaperTradeUpdate() {
  window.dispatchEvent(new Event('quantora:paper-trade-updated'));
}

export default function TradingPage() {
  const { logout, token } = useAuth();
  const [market, setMarket] = useState('IN');
  const [symbol, setSymbol] = useState('RELIANCE');
  const [symbolLoadNonce, setSymbolLoadNonce] = useState(0);
  const [quotes, setQuotes] = useState([]);
  const [history, setHistory] = useState([]);
  const [interval, setIntervalName] = useState('15m');
  const [company, setCompany] = useState(null);
  const [portfolios, setPortfolios] = useState([]);
  const [orders, setOrders] = useState([]);
  const [side, setSide] = useState('BUY');
  const [orderType, setOrderType] = useState('MARKET');
  const [quantity, setQuantity] = useState('10');
  const [price, setPrice] = useState('');
  const [riskPercent, setRiskPercent] = useState(1);
  const [orderAdvancedOpen, setOrderAdvancedOpen] = useState(false);
  const [stopLoss, setStopLoss] = useState('');
  const [target, setTarget] = useState('');
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [watchlistPage, setWatchlistPage] = useState(1);
  const [tab, setTab] = useState('positions');
  const [centerPaneTab, setCenterPaneTab] = useState('chart');
  const [rightPaneTab, setRightPaneTab] = useState('order');
  const [ai, setAi] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiWhyOpen, setAiWhyOpen] = useState(false);
  const [confluenceOpen, setConfluenceOpen] = useState(false);
  const [confluence, setConfluence] = useState([]);
  const [confluenceLoading, setConfluenceLoading] = useState(false);
  const [screenerResults, setScreenerResults] = useState([]);
  const [screenerFilter, setScreenerFilter] = useState('all');
  const [screenerSort, setScreenerSort] = useState({ key: 'symbol', direction: 'asc' });
  const [screenerLoading, setScreenerLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [autoTrade, setAutoTrade] = useState(false);
  const [autoScope, setAutoScope] = useState('active');
  const [minConfidence, setMinConfidence] = useState(60);
  const [orderQuantity, setOrderQuantity] = useState(5);
  const [riskSizedQuantity, setRiskSizedQuantity] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(45);
  const [maxPositions, setMaxPositions] = useState(5);
  const [dailyLossPercent, setDailyLossPercent] = useState(2);
  const [allowShort, setAllowShort] = useState(false);
  const [skipOnAnomaly, setSkipOnAnomaly] = useState(false);
  const [scanCountdown, setScanCountdown] = useState(15);
  const [autoLog, setAutoLog] = useState([]);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandMarket, setCommandMarket] = useState('IN');
  const [commandResults, setCommandResults] = useState([]);
  const [commandError, setCommandError] = useState('');
  const [tick, setTick] = useState(null);
  const [positionTickPrices, setPositionTickPrices] = useState({});
  const [feedStatus, setFeedStatus] = useState('connecting');
  const [placingOrder, setPlacingOrder] = useState(false);
  const inFlightOrderRef = useRef(false);
  const socketRef = useRef(null);
  const scanCountdownRef = useRef(15);
  const autoScanInProgressRef = useRef(false);
  const autoScanRef = useRef(null);
  const cooldownsRef = useRef(new Map());
  const autoDayStartsRef = useRef(new Map());
  const ordersLoadedRef = useRef(false);
  const initialOrdersSeenRef = useRef(false);
  const bracketExitSeenRef = useRef(new Set());
  const commandInputRef = useRef(null);
  const searchInputRef = useRef(null);
  const orderTicketRef = useRef(null);
  const orderQuantityInputRef = useRef(null);
  const lastExternalPriceRef = useRef(null);
  const lastExternalQuoteRef = useRef(null);
  const activeQuoteRef = useRef(null);
  const lastExternalTickAtRef = useRef(0);
  const latestStateRef = useRef(null);

  const activePortfolio = portfolios.find((portfolio) => portfolio.market === market) || null;
  const activeCashBalance = Number(activePortfolio?.cashBalance) || 0;
  const activeQuote = quotes.find((quote) => quote.symbol === symbol) || null;
  const currency = getCurrency(market);
  const currencySymbol = currency === 'INR' ? '₹' : '$';
  const positions = activePortfolio?.positions || EMPTY_POSITIONS;
  const activePosition = positions.find((position) => position.symbol === symbol);
  const usedMargin = positions.reduce(
    (sum, position) => sum + Math.abs(Number(position.quantity) || 0) * (Number(position.avgBuyPrice) || 0),
    0
  );
  const orderEntryPrice = Number(price || activeQuote?.price) || 0;
  const selectedStopLoss = Number(stopLoss || (ai?.signal === 'BUY' ? ai?.suggestedStopLoss : 0)) || 0;
  const selectedTarget = Number(target || (ai?.signal === 'BUY' ? ai?.suggestedTarget : 0)) || 0;
  const riskPerShare = (selectedStopLoss > 0 ? Math.abs(orderEntryPrice - selectedStopLoss) : 0) || Number(ai?.atr) || 0;
  const estimatedRisk = riskPerShare * (Number(quantity) || 0);
  const rewardRisk = riskPerShare > 0 && selectedTarget > 0
    ? Math.abs(selectedTarget - orderEntryPrice) / riskPerShare
    : null;

  useLayoutEffect(() => {
    const isCurrentQuote = activeQuote
      && activeQuote.symbol === symbol
      && (!activeQuote.market || activeQuote.market === market);
    activeQuoteRef.current = isCurrentQuote ? activeQuote : null;
    if (
      isCurrentQuote
      && Number(activeQuote.price) > 0
      && (!lastExternalTickAtRef.current || Date.now() - lastExternalTickAtRef.current >= 5000)
    ) {
      lastExternalQuoteRef.current = activeQuote;
      lastExternalPriceRef.current = Number(activeQuote.price);
    }
  }, [activeQuote, market, symbol]);

  useLayoutEffect(() => {
    const dayKey = `${market}:${getLocalDateKey()}`;
    const positionValue = positions.reduce((sum, position) => {
      const ltp = getPositionLtp(position, {
        market,
        quotes,
        tickPrices: positionTickPrices,
        activeSymbol: symbol,
        activeQuote,
        activeTick: tick,
      });
      return sum + getPositionMarketValue(position, ltp);
    }, 0);
    const currentEquity = (Number(activePortfolio?.cashBalance) || 0) + positionValue;
    if (!autoDayStartsRef.current.has(dayKey)) {
      autoDayStartsRef.current.set(dayKey, currentEquity);
    }
    const dailyPnL = currentEquity - autoDayStartsRef.current.get(dayKey);
    const quotesMap = new Map(
      quotes.map((quote) => [quote.symbol, quote])
    );
    latestStateRef.current = {
      autoTrade,
      autoScope,
      allowShort,
      skipOnAnomaly,
      cooldownSeconds,
      dailyLossPercent,
      history,
      interval,
      market,
      maxPositions,
      minConfidence,
      orderQuantity,
      portfolios,
      positions,
      orders,
      positionTickPrices,
      quotes,
      quotesMap,
      riskSizedQuantity,
      symbol,
      activeMarket: market,
      signal: ai,
      quote: activeQuote,
      dailyPnL,
      token: getStoredToken() || token,
      config: {
        autoTrade,
        autoScope,
        allowShort,
        skipOnAnomaly,
        minConfidence,
        maxPositions,
        dailyLossPercent,
        cooldownSeconds,
        orderQuantity,
        riskSizedQuantity,
      },
    };
  });

  const notify = useCallback((message, type = 'success') => {
    setToast({ message, type });
  }, []);

  const loadTradingData = useCallback(async () => {
    try {
      const [nextPortfolios, nextOrders] = await Promise.all([
        fetchPaperPortfolios(),
        fetchPaperOrders(),
      ]);
      setPortfolios(nextPortfolios);
      setOrders(nextOrders);
      ordersLoadedRef.current = true;
    } catch (error) {
      if (isUnauthorizedError(error)) return;
      notify(error.message || 'Unable to refresh your paper trading account.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    const timer = window.setTimeout(loadTradingData, 0);
    return () => window.clearTimeout(timer);
  }, [loadTradingData]);

  useEffect(() => {
    if (!ordersLoadedRef.current) return;
    if (!initialOrdersSeenRef.current) {
      orders.forEach((order) => {
        if (order.exitReason && order._id) bracketExitSeenRef.current.add(order._id);
      });
      initialOrdersSeenRef.current = true;
      return;
    }
    orders.forEach((order) => {
      if (!order.exitReason || !order._id || bracketExitSeenRef.current.has(order._id)) return;
      bracketExitSeenRef.current.add(order._id);
      const orderCurrency = getCurrency(order.market);
      const reason = order.exitReason === 'SL_HIT' ? 'Stop-Loss hit' : 'Target hit';
      notify(`${reason} (${order.exitReason}) on ${order.symbol} at ${formatMoney(order.filledPrice, orderCurrency)}.`, 'success');
    });
  }, [orders, notify]);

  useEffect(() => {
    const hasBracketPosition = portfolios.some((portfolio) => (
      portfolio.positions || []
    ).some((position) => position.stopLoss != null || position.target != null));
    if (!autoTrade && !hasBracketPosition) return undefined;
    const timer = window.setInterval(loadTradingData, 4000);
    return () => window.clearInterval(timer);
  }, [autoTrade, loadTradingData, portfolios]);

  useEffect(() => {
    if (!activePortfolio) return;
    const dayKey = `${market}:${getLocalDateKey()}`;
    if (!autoDayStartsRef.current.has(dayKey)) {
      autoDayStartsRef.current.set(
        dayKey,
        Number(activePortfolio.totalEquity) || Number(activePortfolio.cashBalance) || 0
      );
    }
  }, [activePortfolio, market]);

  useEffect(() => {
    let active = true;
    fetchQuotes(market, [symbol])
      .then((nextQuotes) => {
        if (active) setQuotes(nextQuotes);
      })
      .catch((error) => {
        if (active) notify(error.message || 'Market quotes are unavailable.', 'error');
      });
    return () => {
      active = false;
    };
  }, [market, notify, symbol]);

  useEffect(() => {
    let active = true;
    const loadSymbolData = async () => {
      try {
        const [bars, overview] = await Promise.all([
          fetchSymbolHistory(symbol, market, 120, interval),
          fetchCompanyOverview(symbol, market),
        ]);
        if (!active) return;
        setHistory(bars);
        setCompany(overview);
      } catch (error) {
        if (active) {
          setHistory([]);
          setCompany(null);
          notify(error.message || `Unable to load ${symbol} market data.`, 'error');
        }
      }
    };
    const timer = window.setTimeout(loadSymbolData, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [symbol, market, interval, notify, symbolLoadNonce]);

  useEffect(() => {
    let active = true;
    let fallbackTimer = null;
    let streamTimeout = null;
    let polling = false;
    let pollErrorReported = false;
    const pollQuotes = async () => {
      if (!active || polling) return;
      polling = true;
      try {
        const nextQuotes = await fetchQuotes(market, [symbol]);
        if (!active) return;
        pollErrorReported = false;
        setQuotes(nextQuotes);
        const quote = nextQuotes.find((item) => item.symbol === symbol);
        if (quote) {
          const currentPrice = Number(quote.price);
          const previousPrice = Number(lastExternalPriceRef.current);
          const direction = Number.isFinite(previousPrice)
            ? Math.sign(currentPrice - previousPrice)
            : 0;
          lastExternalPriceRef.current = currentPrice;
          lastExternalQuoteRef.current = quote;
          lastExternalTickAtRef.current = Date.now();
          setTick({ ...quote, symbol, market, direction, ts: Date.now() });
        }
        setFeedStatus('live');
      } catch (error) {
        if (active && !pollErrorReported) {
          pollErrorReported = true;
          setFeedStatus('connecting');
          notify(error.message || 'Market quotes are unavailable.', 'error');
        }
      } finally {
        polling = false;
      }
    };
    const startFallbackPolling = () => {
      if (!active || fallbackTimer !== null) return;
      pollQuotes();
      fallbackTimer = window.setInterval(pollQuotes, 4000);
    };
    const stopFallbackPolling = () => {
      if (fallbackTimer === null) return;
      window.clearInterval(fallbackTimer);
      fallbackTimer = null;
    };
    const watchStream = () => {
      if (streamTimeout !== null) window.clearTimeout(streamTimeout);
      streamTimeout = window.setTimeout(() => {
        setTick(null);
        setFeedStatus('connecting');
        startFallbackPolling();
      }, 7000);
    };

    if (import.meta.env.PROD && !import.meta.env.VITE_WS_URL) {
      startFallbackPolling();
      return () => {
        active = false;
        stopFallbackPolling();
      };
    }

    if (typeof WebSocket === 'undefined') {
      startFallbackPolling();
      return () => {
        active = false;
        stopFallbackPolling();
      };
    }

    let socket;
    try {
      socket = new WebSocket(`${WS_BASE}/ws/market`);
    } catch {
      startFallbackPolling();
      return () => {
        active = false;
        stopFallbackPolling();
      };
    }
    socketRef.current = socket;
    socket.onopen = () => {
      if (!active) return;
      stopFallbackPolling();
      watchStream();
      setFeedStatus('live');
      const positionSymbols = (latestStateRef.current.positions || [])
        .filter((position) => (position.market || market) === market)
        .map((position) => position.symbol);
      socket.send(JSON.stringify({
        type: 'subscribe',
        market,
        symbols: [...new Set([symbol, ...positionSymbols])],
      }));
    };
    socket.onmessage = (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse(event.data);
        if (payload.type !== 'ticks') return;
        stopFallbackPolling();
        watchStream();
        const list = payload.quotes?.[market] || [];
        if (list.length) setQuotes(list);
        const quote = list.find((item) => item.symbol === symbol);
        if (quote) {
          const currentPrice = Number(quote.price);
          const previousPrice = Number(lastExternalPriceRef.current);
          const direction = Number.isFinite(previousPrice)
            ? Math.sign(currentPrice - previousPrice)
            : 0;
          lastExternalPriceRef.current = currentPrice;
          lastExternalQuoteRef.current = quote;
          lastExternalTickAtRef.current = Date.now();
          setTick({ ...quote, symbol, market, direction, ts: payload.ts });
        }
        setFeedStatus('live');
      } catch (error) {
        console.error('Unable to process market price update:', error);
        setTick(null);
        setFeedStatus('connecting');
      }
    };
    socket.onerror = () => {
      if (!active) return;
      setTick(null);
      setFeedStatus('connecting');
      startFallbackPolling();
    };
    socket.onclose = () => {
      if (!active) return;
      setTick(null);
      setFeedStatus('connecting');
      startFallbackPolling();
    };
    return () => {
      active = false;
      socket.close();
      socketRef.current = null;
      stopFallbackPolling();
      if (streamTimeout !== null) window.clearTimeout(streamTimeout);
    };
  }, [market, notify, symbol]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const positionSymbols = positions
      .filter((position) => (position.market || market) === market)
      .map((position) => position.symbol);
    socket.send(JSON.stringify({
      type: 'subscribe',
      market,
      symbols: [...new Set([symbol, ...positionSymbols])],
    }));
  }, [market, positions, symbol]);

  useEffect(() => {
    if (feedStatus !== 'live') return undefined;
    const timer = window.setInterval(() => {
      const nextTickPrices = {};
      positions.forEach((position) => {
        const positionKey = `${market}:${position.symbol}`;
        const quote = quotes.find((item) => item.symbol === position.symbol);
        const quotePrice = quote?.source && quote.source !== 'yahoo-finance'
          ? 0
          : Number(quote?.price);
        const activeTickPrice = position.symbol === symbol
          && lastExternalTickAtRef.current
          && Date.now() - lastExternalTickAtRef.current < 5000
          ? Number(lastExternalPriceRef.current)
          : 0;
        const backendLivePrice = position.livePriceAvailable === true
          ? Number(position.currentPrice)
          : 0;
        const basePrice = activeTickPrice || quotePrice || backendLivePrice;
        if (!Number.isFinite(basePrice) || basePrice <= 0) return;
        nextTickPrices[positionKey] = basePrice;
      });
      setPositionTickPrices((previous) => {
        const nextKeys = Object.keys(nextTickPrices);
        const previousKeys = Object.keys(previous);
        if (
          nextKeys.length === previousKeys.length
          && nextKeys.every((key) => previous[key] === nextTickPrices[key])
        ) return previous;
        return nextTickPrices;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [feedStatus, market, positions, quotes, symbol]);

  useEffect(() => {
    if (!search.trim()) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      searchMarketSymbols(search, market)
        .then((results) => { if (active) setSearchResults(results); })
        .catch(() => { if (active) setSearchResults([]); });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, market]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const evaluateSymbol = useCallback(async (targetSymbol, targetMarket, bars, availableCash) => {
    const candles = normalizeOhlcvCandles(bars);
    const prices = candles.map((candle) => candle.close);
    if (prices.length < 2) throw new Error(`Not enough historical prices to evaluate ${targetSymbol}.`);
    const response = await fetch(`${AI_BASE}/api/v1/signals/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: targetSymbol,
        market: targetMarket,
        prices,
        candles,
        availableCash: Number(availableCash) || 0,
        riskPercent: 1.0,
      }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const detail = body.detail || body.error || '';
      throw new Error(detail ? `${AI_OFFLINE_MESSAGE} (${detail})` : AI_OFFLINE_MESSAGE);
    }
    return response.json();
  }, []);

  const receiveAiResult = useCallback((result) => {
    setAi(result);
    setAiWhyOpen(false);
    if (result?.signal === 'BUY') {
      if (result.suggestedStopLoss != null) setStopLoss(String(result.suggestedStopLoss));
      if (result.suggestedTarget != null) setTarget(String(result.suggestedTarget));
    } else {
      setStopLoss('');
      setTarget('');
    }
  }, []);

  const evaluateConfluence = useCallback(async (targetSymbol, targetMarket, availableCash) => {
    const timeframes = ['1m', '5m', '15m', '1h'];
    setConfluenceLoading(true);
    try {
      const results = await Promise.all(timeframes.map(async (timeframe) => {
        try {
          const bars = await fetchSymbolHistory(targetSymbol, targetMarket, 80, timeframe);
          if (quoteToPrices(bars).length < 5) return { timeframe, signal: 'N/A' };
          const result = await evaluateSymbol(targetSymbol, targetMarket, bars, availableCash);
          return {
            timeframe,
            signal: ['BUY', 'SELL'].includes(result.signal) ? result.signal : 'HOLD',
            confidence: Math.round(Number(result.confidence || 0) * 100),
          };
        } catch {
          return { timeframe, signal: 'ERR' };
        }
      }));
      setConfluence(results);
    } finally {
      setConfluenceLoading(false);
    }
  }, [evaluateSymbol]);

  async function evaluate() {
    setAiLoading(true);
    setAiError('');
    try {
      const result = await evaluateSymbol(symbol, market, history, activeCashBalance);
      receiveAiResult(result);
      await evaluateConfluence(symbol, market, activeCashBalance);
      return result;
    } catch (error) {
      setAi(null);
      const message = error instanceof TypeError ? AI_OFFLINE_MESSAGE : error.message;
      setAiError(message || AI_OFFLINE_MESSAGE);
      return null;
    } finally {
      setAiLoading(false);
    }
  }

  useEffect(() => {
    if (history.length < 5) return undefined;
    const timer = window.setTimeout(async () => {
      setAiLoading(true);
      setAiError('');
      try {
        const result = await evaluateSymbol(symbol, market, history, activeCashBalance);
        receiveAiResult(result);
        await evaluateConfluence(symbol, market, activeCashBalance);
      } catch (error) {
        setAi(null);
        const message = error instanceof TypeError ? AI_OFFLINE_MESSAGE : error.message;
        setAiError(message || AI_OFFLINE_MESSAGE);
      } finally {
        setAiLoading(false);
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [history, symbol, market, activeCashBalance, evaluateSymbol, evaluateConfluence, receiveAiResult]);

  useEffect(() => {
    if (!commandOpen || commandQuery.trim().length < 1) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      searchMarketSymbols(commandQuery.trim(), commandMarket)
        .then((results) => {
          if (active) {
            setCommandResults(results);
            setCommandError('');
          }
        })
        .catch((error) => {
          if (active) {
            setCommandResults([]);
            setCommandError(error.message || 'Symbol search is unavailable.');
          }
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [commandMarket, commandOpen, commandQuery]);

  useEffect(() => {
    function onKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandMarket(market);
        setCommandQuery('');
        setCommandResults([]);
        setCommandError('');
        setCommandOpen((open) => !open);
      } else if (event.key === 'Escape') {
        setCommandOpen(false);
        setAiWhyOpen(false);
        setConfluenceOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [market]);

  useEffect(() => {
    if (!commandOpen) return undefined;
    const timer = window.setTimeout(() => commandInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [commandOpen]);

  const selectSymbol = useCallback((nextSymbol) => {
    if (nextSymbol === symbol) setSymbolLoadNonce((value) => value + 1);
    setSymbol(nextSymbol);
    setHistory([]);
    setCompany(null);
    setAi(null);
    setConfluence([]);
    setAiWhyOpen(false);
    setStopLoss('');
    setTarget('');
    setAiError('');
    setToast(null);
    setTick(null);
    lastExternalPriceRef.current = null;
    lastExternalQuoteRef.current = null;
    lastExternalTickAtRef.current = 0;
    setPrice('');
  }, [symbol]);

  function changeOrderSide(nextSide) {
    if (nextSide === side) return;
    setSide(nextSide);
    if (nextSide !== 'BUY') {
      setStopLoss('');
      setTarget('');
      return;
    }

    const entryPrice = Number(
      orderType === 'MARKET' ? activeQuote?.price : (price || activeQuote?.price)
    ) || 0;
    const suggestedStopLoss = Number(ai?.signal === 'BUY' ? ai.suggestedStopLoss : 0);
    const suggestedTarget = Number(ai?.signal === 'BUY' ? ai.suggestedTarget : 0);
    const defaults = entryPrice > 0 ? getDefaultLongBrackets(entryPrice, ai?.atr) : null;
    setStopLoss(String(
      entryPrice > 0 && suggestedStopLoss > 0 && suggestedStopLoss < entryPrice
        ? suggestedStopLoss
        : defaults?.stopLoss || ''
    ));
    setTarget(String(
      entryPrice > 0 && suggestedTarget > entryPrice
        ? suggestedTarget
        : defaults?.target || ''
    ));
  }

  function changeOrderPrice(nextPrice) {
    setPrice(nextPrice);
    if (side !== 'BUY') return;
    const entryPrice = Number(nextPrice || activeQuote?.price) || 0;
    if (entryPrice <= 0) return;

    const currentStopLoss = Number(stopLoss || (ai?.signal === 'BUY' ? ai.suggestedStopLoss : 0)) || 0;
    const currentTarget = Number(target || (ai?.signal === 'BUY' ? ai.suggestedTarget : 0)) || 0;
    const defaults = getDefaultLongBrackets(entryPrice, ai?.atr);
    if (currentStopLoss <= 0 || currentStopLoss >= entryPrice) {
      setStopLoss(String(defaults.stopLoss));
    }
    if (currentTarget <= entryPrice) {
      setTarget(String(defaults.target));
    }
  }

  function selectWatchlistSymbol(nextSymbol, nextSide) {
    if (nextSymbol !== symbol) {
      selectSymbol(nextSymbol);
      setSide(nextSide);
    } else {
      changeOrderSide(nextSide);
    }
    focusOrderTicket();
  }

  function focusOrderTicket() {
    setRightPaneTab('order');
    window.requestAnimationFrame(() => {
      orderTicketRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      orderQuantityInputRef.current?.focus();
    });
  }

  const changeMarket = useCallback((nextMarket) => {
    if (nextMarket === market) return;
    const nextSymbol = nextMarket === 'IN' ? 'RELIANCE' : 'AAPL';
    setMarket(nextMarket);
    setWatchlistPage(1);
    setScreenerResults([]);
    setScreenerFilter('all');
    selectSymbol(nextSymbol);
  }, [market, selectSymbol]);

  async function runScreener() {
    if (!quotes.length) {
      notify('No cached market quotes are available to screen.', 'error');
      return;
    }
    setScreenerLoading(true);
    setScreenerResults([]);
    try {
      const results = [];
      for (let index = 0; index < quotes.length; index += 4) {
        const batch = await Promise.all(quotes.slice(index, index + 4).map(async (quote) => {
          try {
            const bars = await fetchSymbolHistory(quote.symbol, market, 80, '15m');
            const result = await evaluateSymbol(quote.symbol, market, bars, activeCashBalance);
            const latest = Number(quote.price) || quoteToPrices(bars).slice(-1)[0] || 0;
            const atr = Number(result.atr ?? result.indicators?.atr) || 0;
            return {
              symbol: quote.symbol,
              price: latest,
              changePercent: Number(quote.changePercent) || 0,
              rsi14: Number(result.indicators?.rsi14) || 0,
              atr,
              atrRatio: latest > 0 ? atr / latest : 0,
              regime: result.regime || '—',
              signal: result.signal || 'HOLD',
              confidence: Math.round(Number(result.confidence || 0) * 100),
              result,
            };
          } catch (error) {
            return {
              symbol: quote.symbol,
              price: Number(quote.price) || 0,
              changePercent: Number(quote.changePercent) || 0,
              rsi14: null,
              atr: null,
              atrRatio: 0,
              regime: '—',
              signal: 'ERR',
              confidence: 0,
              error: error.message || 'Evaluation failed',
            };
          }
        }));
        results.push(...batch);
      }
      setScreenerResults(results);
    } finally {
      setScreenerLoading(false);
    }
  }

  function selectRiskSize(percent) {
    setRiskPercent(percent);
    const entry = Number(price || activeQuote?.price) || 0;
    const stop = selectedStopLoss;
    const riskDistance = (stop > 0 ? Math.abs(entry - stop) : 0) || Number(ai?.atr) || 0;
    if (!entry || !riskDistance) return;
    const suggested = Math.floor((activeCashBalance * (percent / 100)) / riskDistance);
    const affordable = side === 'BUY' ? Math.floor(activeCashBalance / entry) : Number.POSITIVE_INFINITY;
    const sellLimit = side === 'SELL' && !allowShort ? Math.floor(Number(activePosition?.quantity) || 0) : Number.POSITIVE_INFINITY;
    const boundedQuantity = Math.min(suggested, affordable, sellLimit);
    if (boundedQuantity > 0) setQuantity(String(boundedQuantity));
  }

  function selectCommandSymbol(nextSymbol) {
    if (commandMarket !== market) changeMarket(commandMarket);
    selectSymbol(nextSymbol);
    setTab('positions');
    setCommandOpen(false);
  }

  async function submitOrder() {
    if (inFlightOrderRef.current) {
      notify('Another order is still being submitted. Please wait for it to finish.', 'error');
      return;
    }
    if (!activePortfolio) {
      notify(`No ${market} paper portfolio is available for this account.`, 'error');
      return;
    }
    const entryPrice = Number(
      orderType === 'MARKET' ? activeQuote?.price : (price || activeQuote?.price)
    ) || 0;
    const defaults = entryPrice > 0 ? getDefaultLongBrackets(entryPrice, ai?.atr) : {};
    const orderStopLoss = side === 'BUY'
      ? selectedStopLoss > 0 && selectedStopLoss < entryPrice
        ? selectedStopLoss
        : defaults.stopLoss
      : undefined;
    const orderTarget = side === 'BUY'
      ? selectedTarget > entryPrice
        ? selectedTarget
        : defaults.target
      : undefined;
    inFlightOrderRef.current = true;
    setPlacingOrder(true);
    try {
      const result = await placePaperOrder({
        portfolioId: activePortfolio._id || activePortfolio.id,
        symbol,
        market,
        side,
        orderType,
        qty: Number(quantity),
        price: orderType === 'MARKET' ? null : Number(price || activeQuote?.price),
        stopLoss: side === 'BUY' ? orderStopLoss : undefined,
        target: side === 'BUY' ? orderTarget : undefined,
        setupTag: 'Manual',
      });
      const filledPrice = result.order?.filledPrice ?? activeQuote?.price;
      notify(`${side} ${quantity} ${symbol} filled at ${formatMoney(filledPrice, currency)}.`, 'success');
      await loadTradingData();
      announcePaperTradeUpdate();
    } catch (error) {
      if (isUnauthorizedError(error)) return;
      notify(getOrderErrorMessage(error), 'error');
    } finally {
      inFlightOrderRef.current = false;
      setPlacingOrder(false);
    }
  }

  async function exitPosition(position) {
    if (!activePortfolio || inFlightOrderRef.current) return;
    inFlightOrderRef.current = true;
    try {
      const positionQuantity = Number(position.quantity);
      const result = await placePaperOrder({
        portfolioId: activePortfolio._id || activePortfolio.id,
        symbol: position.symbol,
        market,
        side: positionQuantity < 0 || String(position.side || '').toUpperCase() === 'SHORT' ? 'BUY' : 'SELL',
        orderType: 'MARKET',
        qty: Math.abs(positionQuantity),
        setupTag: position.setupTag || 'Manual',
      });
      const livePrice = getPositionLtp(position, {
        market,
        quotes,
        tickPrices: positionTickPrices,
        activeSymbol: symbol,
        activeQuote,
        activeTick: tick,
      });
      notify(`Exited ${Math.abs(Number(position.quantity))} ${position.symbol} at ${formatMoney(result.order?.filledPrice ?? livePrice, currency)}.`, 'success');
      await loadTradingData();
      announcePaperTradeUpdate();
    } catch (error) {
      if (isUnauthorizedError(error)) return;
      notify(error.message || `Could not exit ${position.symbol}.`, 'error');
    } finally {
      inFlightOrderRef.current = false;
    }
  }

  const appendAutoLog = useCallback((text) => {
    setAutoLog((previous) => [{ time: getTimestamp(), text }, ...previous].slice(0, 100));
  }, []);

  const scanAutoTrade = useCallback(async () => {
    if (autoScanInProgressRef.current) return;
    autoScanInProgressRef.current = true;
    try {
      const initialState = latestStateRef.current;
      if (!initialState?.autoTrade) return;
      if (!getStoredToken() && !initialState.token) {
        appendAutoLog('Auto-trade scan skipped — authentication required');
        return;
      }
      const targets = initialState.autoScope === 'watchlist'
        ? [...new Set(initialState.quotes.map((quote) => quote.symbol))]
        : [initialState.symbol];
      if (!targets.length) {
        appendAutoLog(`${initialState.symbol} • HOLD (— conf) — Skipped (watchlist is empty)`);
        return;
      }

      const initialPortfolio = initialState.portfolios.find(
        (portfolio) => portfolio.market === initialState.market
      );
      let scanAvailableCash = Number(initialPortfolio?.cashBalance) || 0;
      const openPositionSymbols = new Set(
        (initialPortfolio?.positions || [])
          .filter((position) => Number(position.quantity) !== 0)
          .map((position) => position.symbol)
      );

      for (const targetSymbol of targets) {
        let currentState = latestStateRef.current;
        if (!currentState?.autoTrade) return;
        if (currentState.market !== initialState.market) return;
        const token = getStoredToken() || currentState.token;
        if (!token) {
          appendAutoLog(`${targetSymbol} • SKIPPED — Authentication required`);
          return;
        }
        let targetPortfolio = currentState.portfolios.find(
          (portfolio) => portfolio.market === currentState.market
        );
        if (!targetPortfolio) {
          appendAutoLog(`${targetSymbol} • HOLD (— conf) — Skipped (no ${currentState.market} portfolio)`);
          continue;
        }
        let targetBars;
        try {
          targetBars = targetSymbol === currentState.symbol
            ? currentState.history
            : await fetchSymbolHistory(targetSymbol, currentState.market, 120, currentState.interval);
        } catch (error) {
          appendAutoLog(`${targetSymbol} • ERROR — History request failed: ${error.message || 'market data unavailable'}`);
          continue;
        }
        if (!Array.isArray(targetBars)) targetBars = [];
        const prices = quoteToPrices(targetBars);
        if (prices.length < 5) {
          appendAutoLog(`${targetSymbol} • HOLD (— conf) — Skipped (insufficient history)`);
          continue;
        }

        try {
          const signalData = await evaluateSymbol(
            targetSymbol,
            currentState.market,
            targetBars,
            scanAvailableCash
          );
          currentState = latestStateRef.current;
          if (!currentState?.autoTrade) return;
          if (currentState.market !== initialState.market) return;
          if (!getStoredToken() && !currentState.token) {
            appendAutoLog(`${targetSymbol} • SKIPPED — Authentication expired before execution`);
            return;
          }
          targetPortfolio = currentState.portfolios.find(
            (portfolio) => portfolio.market === currentState.market
          ) || targetPortfolio;
          const confidence = Math.round(Number(signalData.confidence || 0) * 100);
          const signalName = signalData.signal || 'HOLD';
          const threshold = Number(currentState.minConfidence);
          const heldQuantity = Math.floor(Number(
            targetPortfolio.positions?.find((position) => position.symbol === targetSymbol)?.quantity
          ) || 0);
          if (
            targetSymbol === initialState.symbol
            && currentState.autoScope === 'active'
            && !currentState.allowShort
            && (signalName === 'HOLD' || (signalName === 'SELL' && heldQuantity === 0))
          ) {
            const fallbackSymbols = currentState.quotes
              .map((quote) => quote.symbol)
              .filter((candidate) => candidate !== targetSymbol && !targets.includes(candidate));
            if (fallbackSymbols.length) {
              targets.push(...fallbackSymbols);
              appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Scanning watchlist for actionable BUY signals`);
            } else {
              appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (no watchlist candidates)`);
            }
            continue;
          }
          const anomaly = signalData.models?.isolation_forest_anomaly;
          if (currentState.skipOnAnomaly && anomaly?.flagged === true) {
            appendAutoLog(
              `${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (Isolation Forest anomaly; confidence ${confidence}% / threshold ${threshold}%, score ${Number(anomaly.anomaly_score || 0).toFixed(2)})`
            );
            continue;
          }
          if (confidence < threshold) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (below ${threshold}% threshold)`);
            continue;
          }
          if (!['BUY', 'SELL'].includes(signalName)) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (no trade signal)`);
            continue;
          }
          if (signalName === 'SELL' && heldQuantity === 0) {
            const reason = currentState.allowShort
              ? 'short selling is unsupported by this paper account'
              : '0 open shares held';
            if (currentState.autoScope === 'active' && !currentState.allowShort) {
              const fallbackSymbols = currentState.quotes
                .map((quote) => quote.symbol)
                .filter((candidate) => candidate !== targetSymbol && !targets.includes(candidate));
              if (fallbackSymbols.length) {
                targets.push(...fallbackSymbols);
                appendAutoLog(`${targetSymbol} • SELL (${confidence}% conf) — Skipped (${reason}); scanning watchlist for BUY signals`);
                continue;
              }
            }
            appendAutoLog(`${targetSymbol} • SELL (${confidence}% conf) — Skipped SELL (${reason})`);
            continue;
          }
          const currentEquity = Number(targetPortfolio.totalEquity) || Number(targetPortfolio.cashBalance) || 0;
          const dayKey = `${currentState.market}:${getLocalDateKey()}`;
          if (!autoDayStartsRef.current.has(dayKey)) autoDayStartsRef.current.set(dayKey, currentEquity);
          const dayStartEquity = autoDayStartsRef.current.get(dayKey);
          const configuredLossPercent = Number(currentState.dailyLossPercent);
          const calculatedDailyLossLimit = dayStartEquity > 0
            && Number.isFinite(configuredLossPercent)
            && configuredLossPercent > 0
            ? dayStartEquity * configuredLossPercent / 100
            : 0;
          const maxDailyLoss = Number.isFinite(calculatedDailyLossLimit) && calculatedDailyLossLimit > 0
            ? calculatedDailyLossLimit
            : currentState.market === 'IN' ? 25000 : 500;
          const dailyPnL = currentState.dailyPnL ?? (currentEquity - dayStartEquity);
          const realizedOrTotalLoss = Math.max(0, -Number(dailyPnL || 0));
          if (maxDailyLoss > 0 && realizedOrTotalLoss >= maxDailyLoss) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (daily loss limit reached: ${formatMoney(realizedOrTotalLoss, getCurrency(currentState.market))} / ${formatMoney(maxDailyLoss, getCurrency(currentState.market))})`);
            continue;
          }
          if (signalName === 'BUY' && heldQuantity === 0 && openPositionSymbols.size >= Math.max(1, Number(currentState.maxPositions) || 5)) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (max ${currentState.maxPositions} open positions reached)`);
            continue;
          }
          const cooldownUntil = cooldownsRef.current.get(targetSymbol) || 0;
          if (Date.now() < cooldownUntil) {
            const remaining = Math.ceil((cooldownUntil - Date.now()) / 1000);
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (${remaining}s cooldown)`);
            continue;
          }
          const latestQuote = currentState.quotesMap?.get(targetSymbol)
            || currentState.quotes.find((item) => item.symbol === targetSymbol);
          const quotePrice = Number(latestQuote?.price);
          const latestClose = prices[prices.length - 1];
          const marketPrice = Number(quotePrice || latestClose);
          if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (no valid live price)`);
            continue;
          }
          const entryPrice = Number(quotePrice || latestClose);
          const signalAtr = Number(signalData?.atr);
          const atrVal = Number.isFinite(signalAtr) && signalAtr > 0
            ? signalAtr
            : Math.max(entryPrice * 0.004, 0.5);
          const suggestedStopLoss = Number(signalData?.suggestedStopLoss);
          const suggestedTarget = Number(signalData?.suggestedTarget);
          const rawFallbackStopLoss = Number((entryPrice - atrVal * 1.5).toFixed(2));
          const rawFallbackTarget = Number((entryPrice + atrVal * 2.5).toFixed(2));
          const fallbackTarget = Number.isFinite(rawFallbackTarget) && rawFallbackTarget > entryPrice
            ? rawFallbackTarget
            : Number((entryPrice + Math.max(entryPrice * 0.01, 0.01)).toFixed(2));
          const stopFloor = Math.min(0.01, entryPrice / 2);
          const stopLoss = Number.isFinite(suggestedStopLoss) && suggestedStopLoss > 0 && suggestedStopLoss < entryPrice
            ? suggestedStopLoss
            : Math.max(stopFloor, Math.min(rawFallbackStopLoss, Number((entryPrice * 0.99).toFixed(2))));
          const target = Number.isFinite(suggestedTarget) && suggestedTarget > 0 && suggestedTarget > entryPrice
            ? suggestedTarget
            : fallbackTarget;
          if (!Number.isFinite(stopLoss) || stopLoss <= 0 || stopLoss >= entryPrice
            || !Number.isFinite(target) || target <= entryPrice) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (could not calculate valid stop-loss and target)`);
            continue;
          }
          const aiQty = Math.min(Math.floor(Number(signalData.recommendedQty) || 0), 25);
          const maxAffordable = Math.floor(scanAvailableCash / marketPrice);
          const desiredQty = currentState.riskSizedQuantity
            ? aiQty
            : Math.floor(Number(currentState.orderQuantity) || 0);
          const orderQty = signalName === 'BUY'
            ? Math.min(desiredQty, maxAffordable, heldQuantity < 0 ? Math.abs(heldQuantity) : Number.POSITIVE_INFINITY)
            : heldQuantity > 0 ? Math.min(desiredQty, heldQuantity) : desiredQty;
          if (orderQty < 1) {
            let reason = 'configured quantity is zero';
            if (signalName === 'BUY' && maxAffordable < 1) reason = 'insufficient available cash';
            else if (currentState.riskSizedQuantity && aiQty < 1) reason = 'AI risk-sized quantity is zero';
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (${reason})`);
            continue;
          }
          if (inFlightOrderRef.current) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (another order is in flight)`);
            continue;
          }
          inFlightOrderRef.current = true;
          try {
            const result = await placePaperOrder({
              portfolioId: targetPortfolio._id || targetPortfolio.id,
              symbol: targetSymbol,
              market: currentState.market,
              side: signalName,
              orderType: 'MARKET',
              qty: orderQty,
              stopLoss: signalName === 'BUY' ? stopLoss : undefined,
              target: signalName === 'BUY' ? target : undefined,
              setupTag: 'AI Signal',
            });
            cooldownsRef.current.set(targetSymbol, Date.now() + Math.max(45, Number(currentState.cooldownSeconds) || 45) * 1000);
            const fill = Number(result.order?.filledPrice ?? latestQuote?.price) || marketPrice;
            if (signalName === 'BUY') {
              scanAvailableCash = Math.max(0, scanAvailableCash - fill * orderQty);
              openPositionSymbols.add(targetSymbol);
            } else if (heldQuantity > 0) {
              scanAvailableCash += fill * orderQty;
              if (orderQty >= heldQuantity) openPositionSymbols.delete(targetSymbol);
            }
            appendAutoLog(`[EXECUTED] ${targetSymbol} • ${signalName} qty=${orderQty} price=${formatMoney(fill, getCurrency(currentState.market))}`);
            notify(`Auto-trade: ${signalName} ${orderQty} ${targetSymbol} @ ${formatMoney(fill, getCurrency(currentState.market))}`, 'success');
            await loadTradingData();
            announcePaperTradeUpdate();
          } finally {
            inFlightOrderRef.current = false;
          }
        } catch (error) {
          if (isUnauthorizedError(error)) {
            appendAutoLog(`${targetSymbol} • ERROR — Authentication expired; scan stopped`);
            return;
          }
          const detail = error instanceof TypeError ? AI_OFFLINE_MESSAGE : error.message || 'execution failed';
          appendAutoLog(`${targetSymbol} • ERROR — ${detail}`);
          if (detail === AI_OFFLINE_MESSAGE || detail.startsWith(AI_OFFLINE_MESSAGE)) {
            setAiError(detail);
          }
        }
      }
    } finally {
      autoScanInProgressRef.current = false;
    }
  }, [
    appendAutoLog,
    evaluateSymbol,
    loadTradingData,
    notify,
  ]);
  useEffect(() => {
    autoScanRef.current = scanAutoTrade;
  }, [scanAutoTrade]);

  useEffect(() => {
    if (!autoTrade) return undefined;
    const timer = window.setInterval(() => {
      if (autoScanInProgressRef.current) return;
      const next = Math.max(0, scanCountdownRef.current - 1);
      scanCountdownRef.current = next;
      setScanCountdown(next);
      if (next === 0) {
        scanCountdownRef.current = 15;
        setScanCountdown(15);
        autoScanRef.current?.();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoTrade]);

  function toggleAutoTrade() {
    const next = !autoTrade;
    if (next) {
      scanCountdownRef.current = 15;
      setScanCountdown(15);
    }
    setAutoTrade(next);
  }

  function applySignal() {
    if (!ai || !['BUY', 'SELL'].includes(ai.signal)) return;
    changeOrderSide(ai.signal);
    if (Number(ai.recommendedQty) > 0) setQuantity(String(Math.floor(ai.recommendedQty)));
  }

  const realizedPnl = orders
    .filter((order) => order.market === market
      && order.status === 'FILLED'
      && order.realizedPnl != null)
    .reduce((sum, order) => sum + Number(order.realizedPnl || 0), 0);
  const unrealizedPnl = positions.reduce((sum, position) => {
    const ltp = getPositionLtp(position, {
      market,
      quotes,
      tickPrices: positionTickPrices,
      activeSymbol: symbol,
      activeQuote,
      activeTick: tick,
    });
    return sum + getPositionPnl(position, ltp);
  }, 0);
  const totalPnl = realizedPnl + unrealizedPnl;
  const positionsValue = positions.reduce((sum, position) => {
    const ltp = getPositionLtp(position, {
      market,
      quotes,
      tickPrices: positionTickPrices,
      activeSymbol: symbol,
      activeQuote,
      activeTick: tick,
    });
    return sum + getPositionMarketValue(position, ltp);
  }, 0);
  const totalEquity = activeCashBalance + positionsValue;
  const startingCapital = Number(activePortfolio?.startingCapital)
    || (market === 'IN' ? 1000000 : 100000);
  const totalPnlPercent = startingCapital ? (totalPnl / startingCapital) * 100 : 0;
  const currentExternalTick = tick
    && tick.symbol === symbol
    && tick.market === market
    ? tick
    : null;
  const externalPrice = Number(currentExternalTick?.price) || Number(activeQuote?.price) || 0;
  const displayedPrice = externalPrice;
  const dayChangePercent = Number(currentExternalTick?.changePercent ?? activeQuote?.changePercent) || 0;
  const displayedChangePercent = dayChangePercent;
  const priceMovingUp = (currentExternalTick?.direction ?? 0) > 0;
  const priceMovingDown = (currentExternalTick?.direction ?? 0) < 0;
  const avgEntry = activePosition?.avgBuyPrice || null;
  const signalPercent = Math.round(Number(ai?.confidence || 0) * 100);
  const bullishCount = confluence.filter((item) => item.signal === 'BUY').length;
  const bearishCount = confluence.filter((item) => item.signal === 'SELL').length;
  const confluenceDirection = bullishCount === bearishCount ? 'Mixed' : bullishCount > bearishCount ? 'Bullish' : 'Bearish';
  const confluenceCount = Math.max(bullishCount, bearishCount);
  const normalizedReasons = (Array.isArray(ai?.reasons) ? ai.reasons : []).map((reason) => (
    typeof reason === 'string' ? reason : reason?.message || reason?.text || reason?.code || JSON.stringify(reason)
  ));
  const modelSummaries = [
    ['XGBoost', ai?.models?.xgboost],
    ['LightGBM', ai?.models?.lightgbm],
    ['LSTM', ai?.models?.lstm],
  ];
  const randomForestRegime = ai?.models?.random_forest_regime;
  const anomalyModel = ai?.models?.isolation_forest_anomaly;
  const screenerFilters = [
    ['all', 'All'],
    ['buy', 'BUY Signals'],
    ['sell', 'SELL Signals'],
    ['oversold', 'RSI < 30 (Oversold)'],
    ['overbought', 'RSI > 70 (Overbought)'],
    ['high-vol', 'High Vol / ATR'],
  ];
  const screenerRows = screenerResults
    .filter((row) => {
      if (screenerFilter === 'buy') return row.signal === 'BUY';
      if (screenerFilter === 'sell') return row.signal === 'SELL';
      if (screenerFilter === 'oversold') return Number(row.rsi14) < 30;
      if (screenerFilter === 'overbought') return Number(row.rsi14) > 70;
      if (screenerFilter === 'high-vol') return row.regime === 'HIGH_VOL_CHOP' || row.atrRatio >= 0.02;
      return true;
    })
    .sort((left, right) => {
      const direction = screenerSort.direction === 'asc' ? 1 : -1;
      const a = left[screenerSort.key];
      const b = right[screenerSort.key];
      if (typeof a === 'number' && typeof b === 'number') return (a - b) * direction;
      return String(a ?? '').localeCompare(String(b ?? '')) * direction;
    });
  const watchlistPageCount = Math.max(1, Math.min(5, Math.ceil(quotes.length / 10)));
  const selectedWatchlistPage = Math.min(watchlistPage, watchlistPageCount);
  const visibleWatchQuotes = quotes.slice(
    (selectedWatchlistPage - 1) * 10,
    selectedWatchlistPage * 10
  );

  return (
    <main className="quantora-terminal">
      <Navbar
        market={market}
        onMarketChange={changeMarket}
        symbol={symbol}
        quote={activeQuote}
        feedStatus={feedStatus}
        onLogout={logout}
      />
      {toast && <div className={`terminal-toast ${toast.type}`} role={toast.type === 'error' ? 'alert' : 'status'}>{toast.message}</div>}
      <div className="terminal-layout">
        <div className="equity-strip">
          <span>Available Cash <b>{formatMoney(activePortfolio?.cashBalance || 0, currency)}</b></span>
          <span>Used Margin <b>{formatMoney(usedMargin, currency)}</b></span>
          <span>Total Equity <b>{formatMoney(totalEquity, currency)}</b></span>
          <span>Realized P&amp;L <b className={pnlColorClass(realizedPnl)}>{formatMoney(realizedPnl, currency)}</b></span>
          <span>Unrealized P&amp;L <b className={pnlColorClass(unrealizedPnl)}>{formatMoney(unrealizedPnl, currency)}</b></span>
          <span>Total P&amp;L <b className={pnlColorClass(totalPnl)}>{formatMoney(totalPnl, currency)} <small>{totalPnlPercent >= 0 ? '+' : ''}{totalPnlPercent.toFixed(2)}%</small></b></span>
        </div>
        <aside className="marketwatch">
          <div className="marketwatch-tabs">
            <button className="active">Marketwatch</button>
            <button
              aria-label="Next watchlist page"
              title="Next watchlist page"
              onClick={() => setWatchlistPage((page) => page >= watchlistPageCount ? 1 : page + 1)}
            >+</button>
            <span>{quotes.length}</span>
          </div>
          <div className="market-search-wrap">
            <input ref={searchInputRef} className="market-search" value={search} onChange={(event) => { setSearch(event.target.value); if (!event.target.value.trim()) setSearchResults([]); }} placeholder="Search NSE / US symbols…" />
            <kbd>Ctrl+K</kbd>
          </div>
          {searchResults.length > 0 && (
            <div className="search-results">
              {searchResults.map((result) => (
                <button key={result.yahooSymbol} onClick={() => { selectSymbol(result.symbol); setSearch(''); setSearchResults([]); }}>
                  <b>{result.symbol}</b><span>{result.name}</span>
                </button>
              ))}
            </div>
          )}
          <div className="watchlist">
            {visibleWatchQuotes.map((quote) => (
              <div className={`watch-row ${quote.symbol === symbol ? 'selected' : ''}`} key={quote.symbol} onClick={() => selectSymbol(quote.symbol)}>
                <div className="watch-row-main">
                  <div className="watch-symbol">
                    <b>{quote.symbol}</b><span>{market === 'IN' ? 'NSE' : 'US'}</span>
                  </div>
                  <div className={`watch-quote ${quote.changePercent >= 0 ? 'positive' : 'negative'}`}>
                    <b>{formatMoney(quote.price, currency)}</b>
                    <span>
                      {quote.change >= 0 ? '+' : '−'}{formatMoney(Math.abs(Number(quote.change) || 0), currency)}
                      {' · '}{quote.changePercent >= 0 ? '+' : ''}{Number(quote.changePercent || 0).toFixed(2)}%
                    </span>
                  </div>
                </div>
                {quote.symbol === symbol && (
                  <div className="watch-row-actions">
                    <button onClick={(event) => { event.stopPropagation(); selectWatchlistSymbol(quote.symbol, 'BUY'); }}>BUY</button>
                    <button onClick={(event) => { event.stopPropagation(); selectWatchlistSymbol(quote.symbol, 'SELL'); }}>SELL</button>
                    <button onClick={(event) => { event.stopPropagation(); if (quote.symbol === symbol) evaluate(); else selectSymbol(quote.symbol); focusOrderTicket(); }} disabled={aiLoading}>AI</button>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="watchlist-pages">
            {[1, 2, 3, 4, 5].map((page) => (
              <button
                key={page}
                className={selectedWatchlistPage === page ? 'active' : ''}
                disabled={page > watchlistPageCount}
                onClick={() => setWatchlistPage(page)}
              >
                {page}
              </button>
            ))}
          </div>
        </aside>

        <section className="center-pane">
          <div className="center-pane-tabs">
            {[
              ['chart', 'Chart'],
              ['signal', 'AI Signal & MTF'],
              ['risk', 'Risk & Sizing'],
            ].map(([value, label]) => (
              <button key={value} className={centerPaneTab === value ? 'active' : ''} onClick={() => setCenterPaneTab(value)}>
                {label}
              </button>
            ))}
          </div>
          <header className="stock-header">
            <div className="stock-header-row">
              <div className="stock-heading-main">
                <div className="stock-identity" title={company?.name || activeQuote?.name || ''}>
                  <div>
                    <h1>{symbol}</h1>
                  </div>
                  <span className="exchange-pill">{market === 'IN' ? 'NSE' : 'NASDAQ'}</span>
                </div>
                <div className="stock-ltp">
                  <b className={priceMovingUp ? 'positive' : priceMovingDown ? 'negative' : ''}>{formatMoney(displayedPrice, currency)}</b>
                  <span className={displayedChangePercent >= 0 ? 'positive' : 'negative'}>{displayedChangePercent >= 0 ? '+' : ''}{displayedChangePercent.toFixed(2)}%</span>
                </div>
                <div className="stock-range">
                  <span>O {formatOptionalMoney(activeQuote?.open, currency)} · H {formatOptionalMoney(activeQuote?.dayHigh, currency)}</span>
                  <span>L {formatOptionalMoney(activeQuote?.dayLow, currency)} · C {formatOptionalMoney(displayedPrice, currency)}</span>
                </div>
              </div>
              <div className="stock-header-controls">
                <button className="study-evaluate" onClick={evaluate} disabled={aiLoading}>
                  {aiLoading ? 'Evaluating...' : 'Evaluate'}
                </button>
                <button className={`auto-toggle ${autoTrade ? 'on' : ''}`} onClick={toggleAutoTrade} aria-pressed={autoTrade}>
                  <i /> AUTO-TRADE: {autoTrade ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
            {(ai || aiError) && (
              <div className="ai-study-bar">
                {ai && (
                  <>
                    <div className="study-cluster study-signal-cluster">
                      <span className={`study-signal ${ai.signal.toLowerCase()}`}>{ai.signal}</span>
                      <span className="study-confidence">{signalPercent}% conf</span>
                      {ai.regime && <span className={`regime-badge ${String(ai.regime).toLowerCase().replaceAll('_', '-')}`}>{ai.regime.replaceAll('_', ' ')}</span>}
                      <button className="study-why-toggle" onClick={() => setAiWhyOpen((open) => !open)} aria-expanded={aiWhyOpen}>Why</button>
                    </div>
                    <div className="study-center-cluster">
                      <div className="study-cluster study-confluence-cluster">
                        <button
                          className="study-mtf-label"
                          onClick={() => setConfluenceOpen((open) => !open)}
                          aria-expanded={confluenceOpen}
                        >
                          MTF
                        </button>
                        {confluenceOpen && (
                          <div className="confluence-pills">
                            {['1m', '5m', '15m', '1h'].map((timeframe) => {
                              const item = confluence.find((result) => result.timeframe === timeframe);
                              return <span key={timeframe} className={`confluence-pill ${String(item?.signal || 'pending').toLowerCase()}`}>{timeframe} {confluenceLoading && !item ? '…' : item?.signal || '—'}</span>;
                            })}
                          </div>
                        )}
                        <span className="confluence-summary">{confluenceLoading ? 'Scanning…' : `${confluenceCount}/4 ${confluenceDirection}`}</span>
                      </div>
                      <div className="study-cluster study-metrics-cluster">
                        <span>RSI <b>{ai.indicators?.rsi14 ?? '—'}</b></span>
                        <span>ATR <b>{ai.atr ?? '—'}</b></span>
                      </div>
                    </div>
                    <div className="study-cluster study-levels-cluster">
                      <span>SL <b>{formatMoney(ai.suggestedStopLoss, currency)}</b></span>
                      <span>Target <b>{formatMoney(ai.suggestedTarget, currency)}</b></span>
                      <span>Qty <b>{ai.recommendedQty ?? 0}</b></span>
                      <button className="study-apply" onClick={applySignal} disabled={!['BUY', 'SELL'].includes(ai.signal)}>Apply</button>
                    </div>
                    {aiWhyOpen && (
                      <div className="study-why-popover">
                        <b>Signal rationale</b>
                        {normalizedReasons.length ? (
                          <ul>{normalizedReasons.map((reason, index) => <li key={`${index}-${reason}`}>{reason}</li>)}</ul>
                        ) : <p>No additional rationale was returned.</p>}
                        <div className="study-advanced-metrics">
                          <span>SMA(5) <b>{ai.indicators?.smaShort ?? '—'}</b></span>
                          <span>SMA(15) <b>{ai.indicators?.smaLong ?? '—'}</b></span>
                          <span>EMA(9) <b>{ai.indicators?.ema9 ?? '—'}</b></span>
                          <span>EMA(21) <b>{ai.indicators?.ema21 ?? '—'}</b></span>
                          <span>MACD <b>{ai.indicators?.macdLine ?? ai.indicators?.macd?.line ?? '—'}</b></span>
                          <span>Signal <b>{ai.indicators?.macdSignal ?? ai.indicators?.macd?.signal ?? '—'}</b></span>
                          <span>Hist <b>{ai.indicators?.macdHistogram ?? ai.indicators?.macd?.histogram ?? '—'}</b></span>
                          <span>VWAP <b>{ai.indicators?.vwapProxy ?? ai.indicators?.vwap ?? '—'}</b></span>
                          <span>Window H/L <b>{ai.indicators?.priorWindowHigh ?? ai.indicators?.windowHigh ?? '—'} / {ai.indicators?.priorWindowLow ?? ai.indicators?.windowLow ?? '—'}</b></span>
                        </div>
                        <div className="study-model-breakdown">
                          <span>
                            Random Forest
                            <b>{randomForestRegime?.regime || ai.regime || '—'} · {Math.round(Number(randomForestRegime?.confidence || 0) * 100)}%</b>
                          </span>
                          {modelSummaries.map(([name, model]) => (
                            <span key={name}>
                              {name}
                              <b>{model?.signal || '—'} · {Math.round(Number(model?.confidence || 0) * 100)}%</b>
                            </span>
                          ))}
                          <span>
                            Isolation Forest
                            <b>{anomalyModel?.flagged || anomalyModel?.is_anomaly ? `ANOMALY · ${Number(anomalyModel.anomaly_score || 0).toFixed(2)}` : 'No anomaly'}</b>
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
                {aiError && <span className="ai-inline-warning" role="alert">{aiError}</span>}
              </div>
            )}
          </header>

          {autoTrade && (
            <div className="auto-control-strip">
              <span className="auto-countdown"><i /> Next scan in <b>{scanCountdown}s</b></span>
              <label>Scope
                <select value={autoScope} onChange={(event) => setAutoScope(event.target.value)}>
                  <option value="active">Active Symbol</option>
                  <option value="watchlist">Watchlist / BUY Signals</option>
                </select>
              </label>
              <label>Min Confidence
                <span className="auto-range-control">
                  <input type="range" min="50" max="90" step="1" value={minConfidence} onChange={(event) => setMinConfidence(Number(event.target.value))} />
                  <b>{minConfidence}%</b>
                </span>
              </label>
              <label>Order Qty
                <input type="number" min="1" step="1" value={orderQuantity} onChange={(event) => setOrderQuantity(Math.max(1, Number(event.target.value) || 1))} disabled={riskSizedQuantity} />
              </label>
              <label className="auto-risk-toggle"><input type="checkbox" checked={riskSizedQuantity} onChange={(event) => setRiskSizedQuantity(event.target.checked)} /> AI Risk-Sized</label>
              <label>Cooldown
                <span className="auto-cooldown"><input type="number" min="45" step="5" value={cooldownSeconds} onChange={(event) => setCooldownSeconds(Math.max(45, Number(event.target.value) || 45))} /> s</span>
              </label>
              <label>Max Positions
                <input type="number" min="1" max="20" value={maxPositions} onChange={(event) => setMaxPositions(Math.max(1, Number(event.target.value) || 1))} />
              </label>
              <label>Daily Loss
                <span className="auto-cooldown"><input type="number" min="0.5" max="10" step="0.5" value={dailyLossPercent} onChange={(event) => setDailyLossPercent(Math.max(0.5, Number(event.target.value) || 2))} /> %</span>
              </label>
              <label className="auto-risk-toggle" title="Short selling is unsupported by the paper engine; attempts are logged and skipped."><input type="checkbox" checked={allowShort} onChange={(event) => setAllowShort(event.target.checked)} /> Allow Short*</label>
              <label className="auto-risk-toggle"><input type="checkbox" checked={skipOnAnomaly} onChange={(event) => setSkipOnAnomaly(event.target.checked)} /> Skip on Anomaly</label>
            </div>
          )}

          {centerPaneTab === 'chart' && (
            <div className="chart-area">
              <div className="timeframe-bar">
                {['1m', '5m', '15m', '1h', '1d'].map((value) => (
                  <button key={value} className={interval === value ? 'is-active' : ''} onClick={() => setIntervalName(value)}>{value}</button>
                ))}
              </div>
              <LivePriceChart
                symbol={symbol}
                market={market}
                history={history}
                currencySymbol={currencySymbol}
                aiSignal={ai}
                avgEntry={avgEntry}
                tick={tick}
                interval={interval}
              />
            </div>
          )}
          {centerPaneTab === 'signal' && (
            <section className="center-info-panel">
              <div className="center-info-heading">
                <span>AI SIGNAL</span>
                {ai ? <b className={`study-signal ${String(ai.signal).toLowerCase()}`}>{ai.signal} · {signalPercent}%</b> : <button onClick={evaluate} disabled={aiLoading}>{aiLoading ? 'Evaluating…' : 'Evaluate'}</button>}
                {ai?.regime && <span className={`regime-badge ${String(ai.regime).toLowerCase().replaceAll('_', '-')}`}>{ai.regime.replaceAll('_', ' ')}</span>}
              </div>
              <div className="center-mtf-grid">
                {['1m', '5m', '15m', '1h'].map((timeframe) => {
                  const item = confluence.find((result) => result.timeframe === timeframe);
                  return (
                    <div className="center-mtf-card" key={timeframe}>
                      <span>{timeframe}</span>
                      <b className={String(item?.signal || 'pending').toLowerCase()}>{confluenceLoading && !item ? 'Scanning…' : item?.signal || '—'}</b>
                    </div>
                  );
                })}
              </div>
              <div className="center-info-metrics">
                <span>SMA(5) <b>{ai?.indicators?.smaShort ?? '—'}</b></span>
                <span>SMA(15) <b>{ai?.indicators?.smaLong ?? '—'}</b></span>
                <span>RSI(14) <b>{ai?.indicators?.rsi14 ?? '—'}</b></span>
                <span>ATR <b>{ai?.atr ?? '—'}</b></span>
                <span>EMA(9) <b>{ai?.indicators?.ema9 ?? '—'}</b></span>
                <span>EMA(21) <b>{ai?.indicators?.ema21 ?? '—'}</b></span>
                <span>MACD <b>{ai?.indicators?.macdLine ?? ai?.indicators?.macd?.line ?? '—'}</b></span>
                <span>VWAP <b>{ai?.indicators?.vwapProxy ?? ai?.indicators?.vwap ?? '—'}</b></span>
              </div>
              <ul className="center-signal-reasons">
                {normalizedReasons.length ? normalizedReasons.map((reason, index) => <li key={`${index}-${reason}`}>{reason}</li>) : <li>Evaluate the active symbol to view signal rationale.</li>}
              </ul>
            </section>
          )}
          {centerPaneTab === 'risk' && (
            <section className="center-info-panel risk-info-panel">
              <div className="center-info-heading">
                <span>POSITION RISK & SIZING</span>
                <b>{formatMoney(activeCashBalance, currency)} available</b>
              </div>
              <div className="center-info-metrics">
                <span>Entry <b>{formatMoney(orderEntryPrice, currency)}</b></span>
                <span>Stop-Loss <b>{selectedStopLoss > 0 ? formatMoney(selectedStopLoss, currency) : '—'}</b></span>
                <span>Target <b>{selectedTarget > 0 ? formatMoney(selectedTarget, currency) : '—'}</b></span>
                <span>Estimated Risk <b>{riskPerShare > 0 ? formatMoney(estimatedRisk, currency) : '—'}</b></span>
                <span>Reward / Risk <b>{rewardRisk == null ? '—' : `${rewardRisk.toFixed(2)}:1`}</b></span>
                <span>Suggested Qty <b>{ai?.recommendedQty ?? '—'}</b></span>
              </div>
              <div className="center-risk-actions">
                {[0.5, 1, 2].map((percent) => (
                  <button key={percent} className={riskPercent === percent ? 'active' : ''} onClick={() => selectRiskSize(percent)}>{percent}% risk</button>
                ))}
                <button onClick={() => { setRightPaneTab('order'); setOrderAdvancedOpen(true); }}>Open order ticket</button>
              </div>
            </section>
          )}
        </section>

        <aside className="right-pane">
          <div className="right-pane-tabs">
            {[
              ['order', 'Order Ticket'],
              ['quant', 'AI Quant'],
              ['screener', 'Screener'],
            ].map(([value, label]) => (
              <button key={value} className={rightPaneTab === value ? 'active' : ''} onClick={() => setRightPaneTab(value)}>
                {label}
              </button>
            ))}
          </div>
          {rightPaneTab === 'order' && (
            <aside className="order-window" ref={orderTicketRef}>
              <header className={side === 'BUY' ? 'buy-head' : 'sell-head'}>{side} · {symbol}</header>
              <div className="order-options-row">
                <div className="side-toggle">
                  <button className={side === 'BUY' ? 'buy' : ''} onClick={() => changeOrderSide('BUY')}>BUY</button>
                  <button className={side === 'SELL' ? 'sell' : ''} onClick={() => changeOrderSide('SELL')}>SELL</button>
                </div>
                <div className="order-types">
                  {['MARKET', 'LIMIT', 'STOP_LOSS'].map((type) => (
                    <button key={type} className={orderType === type ? 'is-active' : ''} onClick={() => setOrderType(type)}>{type === 'STOP_LOSS' ? 'SL' : type}</button>
                  ))}
                </div>
              </div>
              <div className="order-fields">
                <label>Qty<input ref={orderQuantityInputRef} value={quantity} onChange={(event) => setQuantity(event.target.value)} type="number" min="1" /></label>
                {orderType !== 'MARKET' && <label>Price<input value={price} onChange={(event) => changeOrderPrice(event.target.value)} type="number" placeholder={activeQuote?.price || ''} /></label>}
              </div>
              <div className="order-value">
                <span>Value</span>
                <b>{formatMoney((Number(quantity) || 0) * orderEntryPrice, currency)}</b>
              </div>
              <button
                className="order-advanced-toggle"
                onClick={() => setOrderAdvancedOpen((open) => !open)}
                aria-expanded={orderAdvancedOpen}
              >
                {orderAdvancedOpen ? 'Hide risk & brackets' : 'Risk & brackets'}
                <span>{orderAdvancedOpen ? '−' : '+'}</span>
              </button>
              {orderAdvancedOpen && (
                <>
                  <div className="bracket-entry-row">
                    <div className="bracket-levels">
                      <label>SL<input value={stopLoss} onChange={(event) => setStopLoss(event.target.value)} type="number" step="any" placeholder="—" disabled={side !== 'BUY'} /></label>
                      <label>Target<input value={target} onChange={(event) => setTarget(event.target.value)} type="number" step="any" placeholder="—" disabled={side !== 'BUY'} /></label>
                    </div>
                    <label className="setup-tag">Tag
                      <select value="Manual" disabled><option>Manual</option></select>
                    </label>
                  </div>
                  <div className="risk-tools-row">
                    <div className="risk-chips" aria-label="Risk percentage">
                      {[0.5, 1, 2].map((percent) => (
                        <button key={percent} className={riskPercent === percent ? 'active' : ''} onClick={() => selectRiskSize(percent)}>{percent}%</button>
                      ))}
                    </div>
                  </div>
                  <div className="risk-summary">
                    <span>Risk @ SL <b>{riskPerShare > 0 ? formatMoney(estimatedRisk, currency) : '—'}</b></span>
                    <span>R:R <b>{rewardRisk == null ? '—' : `${rewardRisk.toFixed(2)}:1`}</b></span>
                  </div>
                </>
              )}
              <button className={`submit-order ${side === 'BUY' ? 'buy-submit' : 'sell-submit'}`} onClick={submitOrder} disabled={placingOrder || !activePortfolio}>
                {placingOrder ? 'Placing…' : `${side} ${symbol}`}
              </button>
            </aside>
          )}
          {rightPaneTab === 'quant' && (
            <div className="right-pane-content quant-dock">
              <div className="quant-title-row">
                <span>LIVE SIGNAL</span>
                {ai?.regime && <span className={`regime-badge ${String(ai.regime).toLowerCase().replaceAll('_', '-')}`}>{ai.regime.replaceAll('_', ' ')}</span>}
              </div>
              {ai ? (
                <>
                  <div className="quant-signal-value">
                    <b className={`study-signal ${String(ai.signal).toLowerCase()}`}>{ai.signal}</b>
                    <span>{signalPercent}% confidence</span>
                  </div>
                  <div className="quant-metrics-list">
                    <span>SMA(5)<b>{ai.indicators?.smaShort ?? '—'}</b></span>
                    <span>SMA(15)<b>{ai.indicators?.smaLong ?? '—'}</b></span>
                    <span>RSI(14)<b>{ai.indicators?.rsi14 ?? '—'}</b></span>
                    <span>ATR<b>{ai.atr ?? '—'}</b></span>
                    <span>Stop-Loss<b>{formatMoney(ai.suggestedStopLoss, currency)}</b></span>
                    <span>Target<b>{formatMoney(ai.suggestedTarget, currency)}</b></span>
                  </div>
                  <div className="quant-model-heading">
                    <span>MODEL VOTES</span>
                    <span>
                      RANDOM FOREST · {randomForestRegime?.regime || ai.regime || '—'} · {Math.round(Number(randomForestRegime?.confidence || 0) * 100)}%
                    </span>
                  </div>
                  <div className="quant-model-summary">
                    {modelSummaries.map(([name, model]) => (
                      <div className="quant-model-card" key={name}>
                        <span>{name}</span>
                        <b>{model?.signal || '—'}</b>
                        <small>{Math.round(Number(model?.confidence || 0) * 100)}% · {model?.available ? 'model' : 'fallback'}</small>
                      </div>
                    ))}
                  </div>
                  {anomalyModel?.flagged || anomalyModel?.is_anomaly ? (
                    <div className="quant-anomaly-warning" role="status">
                      ISOLATION FOREST FLAG · Unusual market activity ({Number(anomalyModel.anomaly_score || 0).toFixed(2)})
                    </div>
                  ) : (
                    <div className="quant-anomaly-clear">Isolation Forest: no anomaly flagged</div>
                  )}
                  <button className="quant-apply" onClick={() => { applySignal(); setRightPaneTab('order'); }}>Apply signal to ticket</button>
                </>
              ) : (
                <div className="right-pane-empty">
                  <p>Evaluate {symbol} to view the current quant signal.</p>
                  <button onClick={evaluate} disabled={aiLoading}>{aiLoading ? 'Evaluating…' : 'Evaluate'}</button>
                </div>
              )}
            </div>
          )}
          {rightPaneTab === 'screener' && (
            <div className="right-pane-content right-screener">
              <div className="right-screener-controls">
                <select value={screenerFilter} onChange={(event) => setScreenerFilter(event.target.value)}>
                  {screenerFilters.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
                <button onClick={runScreener} disabled={screenerLoading || !quotes.length}>{screenerLoading ? 'Scanning…' : 'Run'}</button>
              </div>
              <span className="right-screener-count">{market} signals · {screenerRows.length}</span>
              <div className="right-screener-list">
                {screenerRows.slice(0, 20).map((row) => (
                  <button key={row.symbol} className="right-screener-row" onClick={() => { selectSymbol(row.symbol); setRightPaneTab('order'); }}>
                    <span><b>{row.symbol}</b><small>{row.regime.replaceAll('_', ' ')}</small></span>
                    <span className={row.signal === 'BUY' ? 'positive' : row.signal === 'SELL' ? 'negative' : ''}>{row.signal}<small>{row.confidence}%</small></span>
                  </button>
                ))}
                {!screenerLoading && !screenerRows.length && <p className="right-pane-empty">Run the screener to rank cached {market} quotes.</p>}
              </div>
            </div>
          )}
        </aside>

        <section className="bottom-workspace">
            <div className="bottom-panel">
              <div className="bottom-tabs">
                {['positions', 'orders', 'screener', 'fundamentals', 'auto'].map((value) => (
                  <button key={value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>
                    {value === 'auto' ? `Auto-Trade Log (${autoLog.length})` : value[0].toUpperCase() + value.slice(1)}
                  </button>
                ))}
              </div>
              {tab === 'positions' && (
                <table>
                  <thead><tr><th>Symbol</th><th>Qty</th><th>Avg</th><th>LTP</th><th>P&amp;L</th><th>Stop / Target</th><th>Setup</th><th /></tr></thead>
                  <tbody>
                    {positions.length ? positions.map((position) => {
                      const ltp = getPositionLtp(position, {
                        market,
                        quotes,
                        tickPrices: positionTickPrices,
                        activeSymbol: symbol,
                        activeQuote,
                        activeTick: tick,
                      });
                      const positionPnl = getPositionPnl(position, ltp);
                      return (
                        <tr key={position._id}>
                          <td>{position.symbol}</td><td>{position.quantity}</td>
                          <td>{formatMoney(position.avgBuyPrice, currency)}</td>
                          <td>{formatMoney(ltp, currency)}</td>
                          <td className={pnlColorClass(positionPnl)}>{formatMoney(positionPnl, currency)}</td>
                          <td>{position.stopLoss == null ? '—' : formatMoney(position.stopLoss, currency)} / {position.target == null ? '—' : formatMoney(position.target, currency)}</td>
                          <td>{position.setupTag || '—'}</td>
                          <td><button onClick={() => exitPosition(position)}>Exit</button></td>
                        </tr>
                      );
                    }) : (
                      <tr><td className="empty-positions" colSpan="8">No open positions in {market} portfolio. Use the order ticket or enable Auto-Trade to open a position.</td></tr>
                    )}
                  </tbody>
                </table>
              )}
              {tab === 'orders' && (
                <table>
                  <thead><tr><th>Time</th><th>Symbol</th><th>Side</th><th>Qty</th><th>Filled</th><th>Bracket</th><th>Setup</th><th>Exit</th><th>Status</th></tr></thead>
                  <tbody>{orders.map((order) => (
                    <tr key={order._id}>
                      <td>{new Date(order.createdAt).toLocaleTimeString()}</td><td>{order.symbol}</td>
                      <td className={order.side === 'BUY' ? 'positive' : 'negative'}>{order.side}</td>
                      <td>{order.quantity}</td>
                      <td>{formatMoney(order.filledPrice, getCurrency(order.market))}</td>
                      <td>{order.stopLoss == null ? '—' : formatMoney(order.stopLoss, getCurrency(order.market))} / {order.target == null ? '—' : formatMoney(order.target, getCurrency(order.market))}</td>
                      <td>{order.setupTag || '—'}</td><td>{order.exitReason || '—'}</td><td>{order.status}</td>
                    </tr>
                  ))}</tbody>
                </table>
              )}
              {tab === 'fundamentals' && company && (
                <div className="fundamentals">
                  <div><span>Sector</span><b>{company.profile?.sector || '—'}</b></div>
                  <div><span>Industry</span><b>{company.profile?.industry || '—'}</b></div>
                  <div><span>Market Cap</span><b>{formatMoney(company.valuation?.marketCap, currency)}</b></div>
                  <div><span>52W Range</span><b>{formatMoney(company.priceRange?.week52Low, currency)} – {formatMoney(company.priceRange?.week52High, currency)}</b></div>
                  <div><span>Trailing PE</span><b>{company.valuation?.trailingPE ?? '—'}</b></div>
                  <div><span>Profit Margin</span><b>{company.financials?.profitMargins == null ? '—' : `${(company.financials.profitMargins * 100).toFixed(2)}%`}</b></div>
                  <div><span>Target Mean</span><b>{formatMoney(company.financials?.targetMeanPrice, currency)}</b></div>
                  <p>{company.profile?.summary}</p>
                </div>
              )}
              {tab === 'fundamentals' && !company && <div className="empty-panel">Company fundamentals are unavailable.</div>}
              {tab === 'screener' && (
                <div className="screener-panel">
                  <div className="screener-toolbar">
                    <span>{market} market signals <b>{screenerResults.length}</b></span>
                    <div className="screener-filters">
                      {screenerFilters.map(([value, label]) => (
                        <button key={value} className={screenerFilter === value ? 'active' : ''} onClick={() => setScreenerFilter(value)}>{label}</button>
                      ))}
                    </div>
                    <button className="screener-run" onClick={runScreener} disabled={screenerLoading || !quotes.length}>{screenerLoading ? 'Scanning…' : 'Run Screener'}</button>
                  </div>
                  {screenerLoading && <div className="empty-panel">Evaluating cached {market} watchlist quotes…</div>}
                  {!screenerLoading && screenerResults.length === 0 && <div className="empty-panel">Run the screener to rank cached watchlist symbols by signal, regime, and RSI.</div>}
                  {screenerResults.length > 0 && (
                    <div className="screener-table-wrap">
                      <table className="screener-table">
                        <thead>
                          <tr>
                            {[
                              ['symbol', 'Symbol'], ['price', 'LTP'], ['changePercent', '% Change'],
                              ['rsi14', 'RSI(14)'], ['regime', 'Regime'], ['signal', 'Signal'], ['confidence', 'Confidence %'],
                            ].map(([key, label]) => (
                              <th key={key}>
                                <button onClick={() => setScreenerSort((sort) => ({
                                  key,
                                  direction: sort.key === key && sort.direction === 'asc' ? 'desc' : 'asc',
                                }))}>{label}{screenerSort.key === key ? screenerSort.direction === 'asc' ? ' ↑' : ' ↓' : ''}</button>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {screenerRows.map((row) => (
                            <tr key={row.symbol} className="screener-row" title={row.error || `Open ${row.symbol} in the terminal`} onClick={() => selectSymbol(row.symbol)}>
                              <td><b>{row.symbol}</b></td>
                              <td>{formatMoney(row.price, currency)}</td>
                              <td className={row.changePercent >= 0 ? 'positive' : 'negative'}>{row.changePercent >= 0 ? '+' : ''}{row.changePercent.toFixed(2)}%</td>
                              <td>{row.rsi14 == null ? '—' : row.rsi14.toFixed(2)}</td>
                              <td><span className={`regime-badge ${String(row.regime).toLowerCase().replaceAll('_', '-')}`}>{row.regime.replaceAll('_', ' ')}</span></td>
                              <td><span className={`study-signal ${row.signal.toLowerCase()}`}>{row.signal}</span></td>
                              <td>{row.confidence}%</td>
                            </tr>
                          ))}
                          {!screenerRows.length && <tr><td colSpan="7">No rows match this filter.</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
              {tab === 'auto' && (
                <div className="auto-log">
                  {autoLog.length ? autoLog.map((entry, index) => (
                    <div key={`${entry.time}-${index}`}><span>[{entry.time}]</span>{entry.text}</div>
                  )) : <p className="empty-log">Auto-Trade is waiting for its first scan.</p>}
                </div>
              )}
            </div>
        </section>
      </div>
      {commandOpen && (
        <div className="command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false); }}>
          <section className="command-palette" role="dialog" aria-modal="true" aria-label="Command palette">
            <header><b>Command Palette</b><kbd>ESC</kbd></header>
            <div className="command-search-row">
              <input
                ref={commandInputRef}
                value={commandQuery}
                onChange={(event) => {
                  setCommandQuery(event.target.value);
                  if (!event.target.value.trim()) {
                    setCommandResults([]);
                    setCommandError('');
                  }
                }}
                placeholder="Search any NSE / US symbol or action…"
              />
              <div className="command-market-switch">
                {['IN', 'US'].map((value) => (
                  <button key={value} className={commandMarket === value ? 'active' : ''} onClick={() => setCommandMarket(value)}>{value}</button>
                ))}
              </div>
            </div>
            <div className="command-section-label">Actions</div>
            <div className="command-actions">
              <button onClick={() => { setCommandOpen(false); evaluate(); }}><span>Evaluate active symbol</span><kbd>↵</kbd></button>
              <button onClick={() => { changeMarket('IN'); setCommandOpen(false); }}><span>Switch market to India · NSE</span><kbd>IN</kbd></button>
              <button onClick={() => { changeMarket('US'); setCommandOpen(false); }}><span>Switch market to US · NASDAQ</span><kbd>US</kbd></button>
              <button onClick={() => { toggleAutoTrade(); setCommandOpen(false); }}><span>{autoTrade ? 'Disable' : 'Enable'} Auto-Trade</span><kbd>A</kbd></button>
            </div>
            {(commandResults.length > 0 || commandError) && <div className="command-section-label">Symbols · {commandMarket}</div>}
            {commandError && <p className="command-error">{commandError}</p>}
            <div className="command-symbol-results">
              {commandResults.map((result) => (
                <button key={`${commandMarket}-${result.yahooSymbol}`} onClick={() => selectCommandSymbol(result.symbol)}>
                  <b>{result.symbol}</b><span>{result.name}</span><kbd>Open</kbd>
                </button>
              ))}
              {commandQuery.trim().length > 0 && !commandResults.length && !commandError && <p>Searching symbols…</p>}
            </div>
            <footer>Navigate to a symbol · Ctrl+K / Cmd+K to toggle</footer>
          </section>
        </div>
      )}
    </main>
  );
}
