import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchQuotes, fetchSymbolHistory, fetchCompanyOverview, searchMarketSymbols } from '../services/market.service';
import { fetchPaperPortfolios, placePaperOrder, fetchPaperOrders } from '../services/paperTrading.service';
import LivePriceChart from '../components/LivePriceChart';
import Navbar from '../components/Navbar';
import { isUnauthorizedError } from '../services/api';
import { formatMoney, pnlColorClass } from '../utils/currency';

const AI_BASE = import.meta.env.VITE_AI_URL || 'http://127.0.0.1:8000';
const WS_BASE = (import.meta.env.VITE_WS_URL || 'ws://localhost:4000').replace(/\/$/, '');
const AI_OFFLINE_MESSAGE = 'AI Engine offline — run: python -m uvicorn app.main:app --reload --port 8000';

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

function quoteToPrices(bars) {
  return bars
    .map((bar) => Number(bar.close))
    .filter((close) => Number.isFinite(close) && close > 0);
}

export default function TradingPage() {
  const { logout } = useAuth();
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
  const [stopLoss, setStopLoss] = useState('');
  const [target, setTarget] = useState('');
  const [setupTag, setSetupTag] = useState('Manual');
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [tab, setTab] = useState('positions');
  const [ai, setAi] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiWhyOpen, setAiWhyOpen] = useState(false);
  const [confluence, setConfluence] = useState([]);
  const [confluenceLoading, setConfluenceLoading] = useState(false);
  const [screenerResults, setScreenerResults] = useState([]);
  const [screenerFilter, setScreenerFilter] = useState('all');
  const [screenerSort, setScreenerSort] = useState({ key: 'symbol', direction: 'asc' });
  const [screenerLoading, setScreenerLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [autoTrade, setAutoTrade] = useState(false);
  const [autoScope, setAutoScope] = useState('active');
  const [minConfidence, setMinConfidence] = useState(65);
  const [orderQuantity, setOrderQuantity] = useState(5);
  const [riskSizedQuantity, setRiskSizedQuantity] = useState(false);
  const [cooldownSeconds, setCooldownSeconds] = useState(45);
  const [maxPositions, setMaxPositions] = useState(5);
  const [dailyLossPercent, setDailyLossPercent] = useState(2);
  const [allowShort, setAllowShort] = useState(false);
  const [scanCountdown, setScanCountdown] = useState(15);
  const [autoLog, setAutoLog] = useState([]);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [commandMarket, setCommandMarket] = useState('IN');
  const [commandResults, setCommandResults] = useState([]);
  const [commandError, setCommandError] = useState('');
  const [tick, setTick] = useState(null);
  const [feedStatus, setFeedStatus] = useState('connecting');
  const [placingOrder, setPlacingOrder] = useState(false);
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
  const lastExternalPriceRef = useRef(null);

  const activePortfolio = portfolios.find((portfolio) => portfolio.market === market) || null;
  const activeCashBalance = Number(activePortfolio?.cashBalance) || 0;
  const activeQuote = quotes.find((quote) => quote.symbol === symbol) || null;
  const currency = getCurrency(market);
  const currencySymbol = currency === 'INR' ? '₹' : '$';
  const positions = activePortfolio?.positions || [];
  const activePosition = positions.find((position) => position.symbol === symbol);
  const orderEntryPrice = Number(price || activeQuote?.price) || 0;
  const selectedStopLoss = Number(stopLoss || ai?.suggestedStopLoss) || 0;
  const selectedTarget = Number(target || ai?.suggestedTarget) || 0;
  const riskPerShare = (selectedStopLoss > 0 ? Math.abs(orderEntryPrice - selectedStopLoss) : 0) || Number(ai?.atr) || 0;
  const estimatedRisk = riskPerShare * (Number(quantity) || 0);
  const rewardRisk = riskPerShare > 0 && selectedTarget > 0
    ? Math.abs(selectedTarget - orderEntryPrice) / riskPerShare
    : null;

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
    const refreshQuotes = () => {
      fetchQuotes(market)
        .then((nextQuotes) => {
          if (active) setQuotes(nextQuotes);
        })
        .catch((error) => {
          if (active) notify(error.message || 'Market quotes are unavailable.', 'error');
        });
    };
    refreshQuotes();
    const timer = window.setInterval(refreshQuotes, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [market, notify]);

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
    const socket = new WebSocket(`${WS_BASE}/ws/market`);
    socketRef.current = socket;
    socket.onopen = () => {
      lastExternalPriceRef.current = null;
      setFeedStatus('live');
      socket.send(JSON.stringify({ type: 'subscribe', market, symbols: [symbol] }));
    };
    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type !== 'ticks') return;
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
          setTick({ ...quote, symbol, market, direction, ts: payload.ts });
        }
        setFeedStatus('live');
      } catch {
        setTick(null);
        setFeedStatus('connecting');
      }
    };
    socket.onerror = () => {
      setTick(null);
      setFeedStatus('connecting');
    };
    socket.onclose = () => {
      setTick(null);
      setFeedStatus('connecting');
    };
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [market, symbol]);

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
    const prices = quoteToPrices(bars);
    if (prices.length < 2) throw new Error(`Not enough historical prices to evaluate ${targetSymbol}.`);
    const response = await fetch(`${AI_BASE}/api/v1/signals/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: targetSymbol,
        market: targetMarket,
        prices,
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
    setPrice('');
  }, [symbol]);

  const changeMarket = useCallback((nextMarket) => {
    if (nextMarket === market) return;
    const nextSymbol = nextMarket === 'IN' ? 'RELIANCE' : 'AAPL';
    setMarket(nextMarket);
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
    const stop = Number(stopLoss || ai?.suggestedStopLoss) || 0;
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
    if (!activePortfolio) {
      notify(`No ${market} paper portfolio is available for this account.`, 'error');
      return;
    }
    if (side === 'BUY' && orderEntryPrice > 0
      && ((selectedStopLoss > 0 && selectedStopLoss >= orderEntryPrice)
        || (selectedTarget > 0 && selectedTarget <= orderEntryPrice))) {
      notify('For a BUY position, Stop-Loss must be below entry and Target must be above entry.', 'error');
      return;
    }
    setPlacingOrder(true);
    try {
      const result = await placePaperOrder({
        portfolioId: activePortfolio._id || activePortfolio.id,
        symbol,
        side,
        type: orderType,
        quantity: Number(quantity),
        price: orderType === 'MARKET' ? undefined : Number(price || activeQuote?.price),
        stopLoss: side === 'BUY' ? selectedStopLoss || undefined : undefined,
        target: side === 'BUY' ? selectedTarget || undefined : undefined,
        setupTag,
      });
      const filledPrice = result.order?.filledPrice ?? activeQuote?.price;
      notify(`${side} ${quantity} ${symbol} filled at ${formatMoney(filledPrice, currency)}.`, 'success');
      await loadTradingData();
    } catch (error) {
      if (isUnauthorizedError(error)) return;
      notify(error.message || 'Order could not be placed.', 'error');
    } finally {
      setPlacingOrder(false);
    }
  }

  async function exitPosition(position) {
    if (!activePortfolio) return;
    try {
      const result = await placePaperOrder({
        portfolioId: activePortfolio._id || activePortfolio.id,
        symbol: position.symbol,
        side: 'SELL',
        type: 'MARKET',
        quantity: position.quantity,
      });
      notify(`Exited ${position.quantity} ${position.symbol} at ${formatMoney(result.order?.filledPrice ?? position.currentPrice, currency)}.`, 'success');
      await loadTradingData();
    } catch (error) {
      if (isUnauthorizedError(error)) return;
      notify(error.message || `Could not exit ${position.symbol}.`, 'error');
    }
  }

  const appendAutoLog = useCallback((text) => {
    setAutoLog((previous) => [{ time: getTimestamp(), text }, ...previous].slice(0, 100));
  }, []);

  const scanAutoTrade = useCallback(async () => {
    if (autoScanInProgressRef.current) return;
    autoScanInProgressRef.current = true;
    try {
      const targets = autoScope === 'top5'
        ? quotes.slice(0, 5).map((quote) => quote.symbol)
        : [symbol];
      if (!targets.length) {
        appendAutoLog(`${symbol} • HOLD (— conf) — Skipped (watchlist is empty)`);
        return;
      }

      const targetPortfolio = portfolios.find((portfolio) => portfolio.market === market);
      let scanAvailableCash = Number(targetPortfolio?.cashBalance) || 0;
      const openPositionSymbols = new Set(
        (targetPortfolio?.positions || [])
          .filter((position) => Number(position.quantity) !== 0)
          .map((position) => position.symbol)
      );

      for (const targetSymbol of targets) {
        let targetBars;
        try {
          targetBars = targetSymbol === symbol
            ? history
            : await fetchSymbolHistory(targetSymbol, market, 120, interval);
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
          const signalData = await evaluateSymbol(targetSymbol, market, targetBars, scanAvailableCash);
          const confidence = Math.round(Number(signalData.confidence || 0) * 100);
          const signalName = signalData.signal || 'HOLD';
          const threshold = Number(minConfidence);
          if (confidence < threshold) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (below ${threshold}% threshold)`);
            continue;
          }
          if (!['BUY', 'SELL'].includes(signalName)) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (no trade signal)`);
            continue;
          }
          if (!targetPortfolio) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (no ${market} portfolio)`);
            continue;
          }
          const heldQuantity = Math.floor(Number(
            targetPortfolio.positions?.find((position) => position.symbol === targetSymbol)?.quantity
          ) || 0);
          if (signalName === 'SELL' && heldQuantity === 0) {
            const reason = allowShort ? 'short selling is unsupported by this paper account' : '0 open shares held';
            appendAutoLog(`${targetSymbol} • SELL (${confidence}% conf) — Skipped SELL (${reason})`);
            continue;
          }
          const currentEquity = Number(targetPortfolio.totalEquity) || Number(targetPortfolio.cashBalance) || 0;
          const dayKey = `${market}:${getLocalDateKey()}`;
          if (!autoDayStartsRef.current.has(dayKey)) autoDayStartsRef.current.set(dayKey, currentEquity);
          const dayStartEquity = autoDayStartsRef.current.get(dayKey);
          const dailyLossLimit = dayStartEquity * (Number(dailyLossPercent) || 2) / 100;
          const dailyDrawdown = dayStartEquity - currentEquity;
          if (dailyDrawdown >= dailyLossLimit) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (daily loss limit reached: ${formatMoney(dailyDrawdown, getCurrency(market))} / ${formatMoney(dailyLossLimit, getCurrency(market))})`);
            continue;
          }
          if (signalName === 'BUY' && heldQuantity === 0 && openPositionSymbols.size >= Math.max(1, Number(maxPositions) || 5)) {
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (max ${maxPositions} open positions reached)`);
            continue;
          }
          const cooldownUntil = cooldownsRef.current.get(targetSymbol) || 0;
          if (Date.now() < cooldownUntil) {
            const remaining = Math.ceil((cooldownUntil - Date.now()) / 1000);
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (${remaining}s cooldown)`);
            continue;
          }
          const quotePrice = Number(quotes.find((item) => item.symbol === targetSymbol)?.price);
          const latestClose = prices[prices.length - 1];
          const marketPrice = Number(quotePrice || latestClose);
          const entryPrice = Number(quotePrice || latestClose);
          const atrVal = Number(signalData?.atr) > 0
            ? Number(signalData.atr)
            : Math.max(entryPrice * 0.004, 0.5);
          const suggestedStopLoss = Number(signalData?.suggestedStopLoss);
          const suggestedTarget = Number(signalData?.suggestedTarget);
          const rawFallbackStopLoss = Number((entryPrice - atrVal * 1.5).toFixed(2));
          const rawFallbackTarget = Number((entryPrice + atrVal * 2.5).toFixed(2));
          const stopFloor = Math.min(0.01, entryPrice / 2);
          const stopLoss = suggestedStopLoss > 0 && suggestedStopLoss < entryPrice
            ? suggestedStopLoss
            : Math.max(stopFloor, Math.min(rawFallbackStopLoss, Number((entryPrice * 0.99).toFixed(2))));
          const target = suggestedTarget > 0 && suggestedTarget > entryPrice
            ? suggestedTarget
            : Math.max(rawFallbackTarget, Number((entryPrice + Math.max(entryPrice * 0.01, 0.01)).toFixed(2)));
          const aiQty = Math.min(Math.floor(Number(signalData.recommendedQty) || 0), 25);
          const maxAffordable = Math.floor(scanAvailableCash / marketPrice);
          const desiredQty = riskSizedQuantity ? aiQty : Math.floor(Number(orderQuantity) || 0);
          const orderQty = signalName === 'BUY'
            ? Math.min(desiredQty, maxAffordable)
            : heldQuantity > 0 ? Math.min(desiredQty, heldQuantity) : desiredQty;
          if (orderQty < 1) {
            let reason = 'configured quantity is zero';
            if (signalName === 'BUY' && maxAffordable < 1) reason = 'insufficient available cash';
            else if (riskSizedQuantity && aiQty < 1) reason = 'AI risk-sized quantity is zero';
            appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Skipped (${reason})`);
            continue;
          }
          const result = await placePaperOrder({
            portfolioId: targetPortfolio._id || targetPortfolio.id,
            symbol: targetSymbol,
            side: signalName,
            type: 'MARKET',
            quantity: orderQty,
            stopLoss,
            target,
            setupTag: 'AI Signal',
          });
          cooldownsRef.current.set(targetSymbol, Date.now() + Math.max(45, Number(cooldownSeconds) || 45) * 1000);
          const fill = Number(result.order?.filledPrice ?? quotes.find((item) => item.symbol === targetSymbol)?.price) || marketPrice;
          if (signalName === 'BUY') {
            scanAvailableCash = Math.max(0, scanAvailableCash - fill * orderQty);
            openPositionSymbols.add(targetSymbol);
          } else if (heldQuantity > 0) {
            scanAvailableCash += fill * orderQty;
            if (orderQty >= heldQuantity) openPositionSymbols.delete(targetSymbol);
          } else {
            scanAvailableCash += fill * orderQty;
            openPositionSymbols.add(targetSymbol);
          }
          appendAutoLog(`${targetSymbol} • ${signalName} (${confidence}% conf) — Executed ${signalName} ${orderQty} ${targetSymbol} @ ${formatMoney(fill, getCurrency(market))}`);
          notify(`Auto-trade: ${signalName} ${orderQty} ${targetSymbol} @ ${formatMoney(fill, getCurrency(market))}`, 'success');
          await loadTradingData();
        } catch (error) {
          if (isUnauthorizedError(error)) return;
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
    autoScope,
    allowShort,
    cooldownSeconds,
    dailyLossPercent,
    evaluateSymbol,
    history,
    interval,
    loadTradingData,
    market,
    maxPositions,
    minConfidence,
    notify,
    orderQuantity,
    portfolios,
    quotes,
    riskSizedQuantity,
    symbol,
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
    setSide(ai.signal);
    if (Number(ai.recommendedQty) > 0) setQuantity(String(Math.floor(ai.recommendedQty)));
  }

  const realizedPnl = orders
    .filter((order) => order.market === market
      && order.side === 'SELL'
      && order.status === 'FILLED'
      && order.realizedPnl != null)
    .reduce((sum, order) => sum + Number(order.realizedPnl || 0), 0);
  const unrealizedPnl = positions.reduce((sum, position) => {
    const liveQuote = quotes.find((quote) => quote.symbol === position.symbol);
    const ltp = Number(liveQuote?.price)
      || Number(position.currentPrice)
      || Number(position.avgBuyPrice)
      || 0;
    const averagePrice = Number(position.avgBuyPrice) || 0;
    const quantityHeld = Number(position.quantity) || 0;
    return sum + ((ltp - averagePrice) * quantityHeld);
  }, 0);
  const totalPnl = realizedPnl + unrealizedPnl;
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
      <div className="terminal-grid">
        <aside className="marketwatch">
          <input className="market-search" value={search} onChange={(event) => { setSearch(event.target.value); if (!event.target.value.trim()) setSearchResults([]); }} placeholder="Search NSE / US symbols…" />
          {searchResults.length > 0 && (
            <div className="search-results">
              {searchResults.map((result) => (
                <button key={result.yahooSymbol} onClick={() => { selectSymbol(result.symbol); setSearch(''); setSearchResults([]); }}>
                  <b>{result.symbol}</b><span>{result.name}</span>
                </button>
              ))}
            </div>
          )}
          <div className="watchlist-head"><span>Marketwatch</span><b>{quotes.length}</b></div>
          <div className="watchlist">
            {quotes.map((quote) => (
              <div className={`watch-row ${quote.symbol === symbol ? 'selected' : ''}`} key={quote.symbol} onClick={() => selectSymbol(quote.symbol)}>
                <div className="watch-row-main">
                  <div className="watch-symbol">
                    <b>{quote.symbol}</b><span>{market === 'IN' ? 'NSE' : 'US'}</span>
                  </div>
                  <div className={`watch-quote ${quote.changePercent >= 0 ? 'positive' : 'negative'}`}>
                    <b>{formatMoney(quote.price, currency)}</b>
                    <span>{quote.changePercent >= 0 ? '+' : ''}{Number(quote.changePercent || 0).toFixed(2)}%</span>
                  </div>
                </div>
                <div className="row-actions">
                  <button aria-label={`Buy ${quote.symbol}`} onClick={(event) => { event.stopPropagation(); setSide('BUY'); selectSymbol(quote.symbol); }}>B</button>
                  <button aria-label={`Sell ${quote.symbol}`} onClick={(event) => { event.stopPropagation(); setSide('SELL'); selectSymbol(quote.symbol); }}>S</button>
                  <button aria-label={`Evaluate ${quote.symbol}`} onClick={(event) => { event.stopPropagation(); selectSymbol(quote.symbol); }}>AI</button>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <section className="workspace">
          <div className="equity-strip">
            <span>Available Cash <b>{formatMoney(activePortfolio?.cashBalance || 0, currency)}</b></span>
            <span>Used Margin <b>{formatMoney(0, currency)}</b></span>
            <span>Total Equity <b>{formatMoney(activePortfolio?.totalEquity || 0, currency)}</b></span>
            <span>Realized P&amp;L <b className={pnlColorClass(realizedPnl)}>{formatMoney(realizedPnl, currency)}</b></span>
            <span>Unrealized P&amp;L <b className={pnlColorClass(unrealizedPnl)}>{formatMoney(unrealizedPnl, currency)}</b></span>
            <span>Total P&amp;L <b className={pnlColorClass(totalPnl)}>{formatMoney(totalPnl, currency)} <small>{totalPnlPercent >= 0 ? '+' : ''}{totalPnlPercent.toFixed(2)}%</small></b></span>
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
                  <span>H {formatMoney(activeQuote?.dayHigh, currency)}</span>
                  <i>·</i>
                  <span>L {formatMoney(activeQuote?.dayLow, currency)}</span>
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
                    <div className="study-cluster study-confluence-cluster">
                      <span className="study-mtf-label">MTF</span>
                      <div className="confluence-pills">
                        {['1m', '5m', '15m', '1h'].map((timeframe) => {
                          const item = confluence.find((result) => result.timeframe === timeframe);
                          return <span key={timeframe} className={`confluence-pill ${String(item?.signal || 'pending').toLowerCase()}`}>{timeframe} {confluenceLoading && !item ? '…' : item?.signal || '—'}</span>;
                        })}
                      </div>
                      <span className="confluence-summary">{confluenceLoading ? 'Scanning…' : `${confluenceCount}/4 ${confluenceDirection}`}</span>
                    </div>
                    <div className="study-cluster study-metrics-cluster">
                      <span>RSI <b>{ai.indicators?.rsi14 ?? '—'}</b></span>
                      <span>ATR <b>{ai.atr ?? '—'}</b></span>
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
                  <option value="top5">Top 5 Watchlist</option>
                </select>
              </label>
              <label>Min Confidence
                <span className="auto-range-control">
                  <input type="range" min="55" max="90" step="1" value={minConfidence} onChange={(event) => setMinConfidence(Number(event.target.value))} />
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
            </div>
          )}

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

          <div className="bottom-workspace">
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
                    {positions.length ? positions.map((position) => (
                      <tr key={position._id}>
                        <td>{position.symbol}</td><td>{position.quantity}</td>
                        <td>{formatMoney(position.avgBuyPrice, currency)}</td>
                        <td>{formatMoney(position.currentPrice, currency)}</td>
                        <td className={position.unrealizedPnl >= 0 ? 'positive' : 'negative'}>{formatMoney(position.unrealizedPnl, currency)}</td>
                        <td>{position.stopLoss == null ? '—' : formatMoney(position.stopLoss, currency)} / {position.target == null ? '—' : formatMoney(position.target, currency)}</td>
                        <td>{position.setupTag || '—'}</td>
                        <td><button onClick={() => exitPosition(position)}>Exit</button></td>
                      </tr>
                    )) : (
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

            <aside className="order-window">
              <header className={side === 'BUY' ? 'buy-head' : 'sell-head'}>{side} · {symbol}</header>
              <div className="order-options-row">
                <div className="side-toggle">
                  <button className={side === 'BUY' ? 'buy' : ''} onClick={() => setSide('BUY')}>BUY</button>
                  <button className={side === 'SELL' ? 'sell' : ''} onClick={() => setSide('SELL')}>SELL</button>
                </div>
                <div className="order-types">
                  {['MARKET', 'LIMIT', 'STOP_LOSS'].map((type) => (
                    <button key={type} className={orderType === type ? 'is-active' : ''} onClick={() => setOrderType(type)}>{type === 'STOP_LOSS' ? 'SL' : type}</button>
                  ))}
                </div>
              </div>
              <div className="order-fields">
                <label>Qty<input value={quantity} onChange={(event) => setQuantity(event.target.value)} type="number" min="1" /></label>
                {orderType !== 'MARKET' && <label>Price<input value={price} onChange={(event) => setPrice(event.target.value)} type="number" placeholder={activeQuote?.price || ''} /></label>}
              </div>
              <div className="bracket-entry-row">
                <div className="bracket-levels">
                  <label>SL<input value={stopLoss} onChange={(event) => setStopLoss(event.target.value)} type="number" step="any" placeholder="—" disabled={side !== 'BUY'} /></label>
                  <label>Target<input value={target} onChange={(event) => setTarget(event.target.value)} type="number" step="any" placeholder="—" disabled={side !== 'BUY'} /></label>
                </div>
                <label className="setup-tag">Tag
                  <select value={setupTag} onChange={(event) => setSetupTag(event.target.value)}>
                    {['AI Signal', 'Breakout', 'Pullback', 'Manual'].map((tag) => <option key={tag}>{tag}</option>)}
                  </select>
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
                <span>Value <b>{formatMoney((Number(quantity) || 0) * orderEntryPrice, currency)}</b></span>
                <span>Risk @ SL <b>{riskPerShare > 0 ? formatMoney(estimatedRisk, currency) : '—'}</b></span>
                <span>R:R <b>{rewardRisk == null ? '—' : `${rewardRisk.toFixed(2)}:1`}</b></span>
              </div>
              <button className={`submit-order ${side === 'BUY' ? 'buy-submit' : 'sell-submit'}`} onClick={submitOrder} disabled={placingOrder || !activePortfolio}>
                {placingOrder ? 'Placing…' : `${side} ${symbol}`}
              </button>
            </aside>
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
