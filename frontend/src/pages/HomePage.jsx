import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchQuotes, fetchSymbolHistory } from '../services/market.service';
import './HomePage.css';

const AI_BASE = import.meta.env.VITE_AI_URL ?? (import.meta.env.PROD ? '' : 'http://127.0.0.1:8000');
const WATCHLIST = [
  { symbol: 'RELIANCE', market: 'IN' },
  { symbol: 'TCS', market: 'IN' },
  { symbol: 'HDFCBANK', market: 'IN' },
  { symbol: 'INFY', market: 'IN' },
  { symbol: 'AAPL', market: 'US' },
  { symbol: 'NVDA', market: 'US' },
];
const PREVIEW_SYMBOLS = WATCHLIST;
const TIMEFRAMES = ['1m', '5m', '15m', '1h', '1d'];

function formatPrice(value, market) {
  if (!Number.isFinite(Number(value))) return '—';
  return new Intl.NumberFormat(market === 'IN' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency: market === 'IN' ? 'INR' : 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

function formatMarketState(value) {
  const states = {
    PREPRE: 'PRE-MARKET',
    PRE: 'PRE-MARKET',
    REGULAR: 'MARKET OPEN',
    POST: 'AFTER-HOURS',
    POSTPOST: 'AFTER-HOURS',
    CLOSED: 'MARKET CLOSED',
  };
  return states[String(value || '').toUpperCase()] || 'LIVE QUOTE';
}

function CandlestickChart({ bars, price, target, stopLoss, currency }) {
  const candles = bars.slice(-42);
  if (!candles.length) {
    return <div className="preview-chart-empty">Waiting for real OHLC market data…</div>;
  }

  const width = 760;
  const height = 220;
  const plotRight = 622;
  const plotTop = 16;
  const plotBottom = 194;
  const values = candles.flatMap((bar) => [bar.high, bar.low]).filter(Number.isFinite);
  if (Number.isFinite(price)) values.push(price);
  if (Number.isFinite(target)) values.push(target);
  if (Number.isFinite(stopLoss)) values.push(stopLoss);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || Math.max(Math.abs(max) * 0.02, 1);
  const y = (value) => plotBottom - ((value - min) / range) * (plotBottom - plotTop);
  const slot = plotRight / candles.length;
  const bodyWidth = Math.max(3, Math.min(10, slot * 0.55));
  const lines = [
    { value: price, label: 'LTP', color: '#387ed1', dash: '4 3' },
    { value: target, label: 'TARGET', color: '#26a69a', dash: '5 4' },
    { value: stopLoss, label: 'STOP', color: '#df514c', dash: '5 4' },
  ].filter((line) => Number.isFinite(line.value));

  return (
    <svg
      className="preview-candles"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Yahoo Finance OHLC candlestick chart"
      preserveAspectRatio="none"
    >
      {[0, 1, 2, 3].map((step) => {
        const gridY = plotTop + ((plotBottom - plotTop) / 3) * step;
        const gridPrice = max - (range / 3) * step;
        return (
          <g key={step}>
            <line x1="0" x2={plotRight} y1={gridY} y2={gridY} stroke="#262a31" />
            <text x="632" y={gridY + 4} fill="#7f8997" fontSize="10">
              {currency}{gridPrice.toFixed(2)}
            </text>
          </g>
        );
      })}
      {candles.map((bar, index) => {
        const x = slot * index + slot / 2;
        const rising = bar.close >= bar.open;
        const color = rising ? '#26a69a' : '#df514c';
        const top = y(Math.max(bar.open, bar.close));
        const bottom = y(Math.min(bar.open, bar.close));
        return (
          <g key={`${bar.time}-${index}`}>
            <line x1={x} x2={x} y1={y(bar.high)} y2={y(bar.low)} stroke={color} strokeWidth="1.2" />
            <rect
              x={x - bodyWidth / 2}
              y={top}
              width={bodyWidth}
              height={Math.max(1.5, bottom - top)}
              fill={color}
              stroke={color}
              strokeWidth="1"
            />
          </g>
        );
      })}
      {lines.map((line) => {
        const lineY = y(line.value);
        return (
          <g key={line.label}>
            <line x1="0" x2={plotRight} y1={lineY} y2={lineY} stroke={line.color} strokeDasharray={line.dash} />
            <rect x="628" y={lineY - 8} width="126" height="16" rx="2" fill={line.color} />
            <text x="634" y={lineY + 3} fill="#fff" fontSize="9" fontWeight="700">
              {line.label} {line.value.toFixed(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export default function HomePage() {
  const { isAuthenticated } = useAuth();
  const [quotes, setQuotes] = useState([]);
  const [selected, setSelected] = useState(PREVIEW_SYMBOLS[0]);
  const [interval, setInterval] = useState('15m');
  const [bars, setBars] = useState([]);
  const [signal, setSignal] = useState(null);
  const [quoteStatus, setQuoteStatus] = useState('connecting');
  const [chartStatus, setChartStatus] = useState('loading');
  const [signalError, setSignalError] = useState('');
  const previewStageRef = useRef(null);

  const quote = useMemo(
    () => quotes.find((item) => item.symbol === selected.symbol && item.market === selected.market) || null,
    [quotes, selected]
  );
  const currency = selected.market === 'IN' ? '₹' : '$';

  const tiltPreview = (event) => {
    if (event.pointerType === 'touch' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stage = previewStageRef.current;
    if (!stage) return;
    const bounds = stage.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    stage.style.setProperty('--preview-rotate-y', `${((x - 0.5) * 8).toFixed(2)}deg`);
    stage.style.setProperty('--preview-rotate-x', `${((0.5 - y) * 8).toFixed(2)}deg`);
  };

  const resetPreviewTilt = () => {
    const stage = previewStageRef.current;
    if (!stage) return;
    stage.style.setProperty('--preview-rotate-y', '-4deg');
    stage.style.setProperty('--preview-rotate-x', '2deg');
  };

  const refreshQuotes = useCallback(async () => {
    try {
      const [india, usa] = await Promise.all([fetchQuotes('IN'), fetchQuotes('US')]);
      const needed = new Set(WATCHLIST.map(({ symbol }) => symbol));
      setQuotes(
        [...india.map((item) => ({ ...item, market: 'IN' })), ...usa.map((item) => ({ ...item, market: 'US' }))]
          .filter((item) => needed.has(item.symbol))
      );
      setQuoteStatus('live');
    } catch {
      setQuoteStatus((current) => current === 'live' ? 'live' : 'unavailable');
    }
  }, []);

  const evaluateSignal = useCallback(async (prices, isCurrent = () => true) => {
    if (prices.length < 2) {
      setSignal(null);
      setSignalError('');
      return;
    }
    try {
      const response = await fetch(`${AI_BASE}/api/v1/signals/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: selected.symbol, market: selected.market, prices }),
      });
      if (!response.ok) throw new Error('AI signal service unavailable');
      const result = await response.json();
      if (isCurrent()) {
        setSignal(result);
        setSignalError('');
      }
    } catch (error) {
      if (isCurrent()) {
        setSignal(null);
        setSignalError(error.message);
      }
    }
  }, [selected]);

  useEffect(() => {
    const firstRefresh = window.setTimeout(refreshQuotes, 0);
    const timer = window.setInterval(refreshQuotes, 10000);
    return () => {
      window.clearTimeout(firstRefresh);
      window.clearInterval(timer);
    };
  }, [refreshQuotes]);

  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      setBars([]);
      setSignal(null);
      setSignalError('');
      setChartStatus((current) => current === 'ready' ? 'refreshing' : 'loading');
      try {
        const history = await fetchSymbolHistory(selected.symbol, selected.market, 90, interval);
        if (!active) return;
        const validBars = history
          .filter((bar) => [bar.open, bar.high, bar.low, bar.close].every((value) => Number.isFinite(Number(value))))
          .map((bar) => ({
            ...bar,
            open: Number(bar.open),
            high: Number(bar.high),
            low: Number(bar.low),
            close: Number(bar.close),
          }));
        setBars(validBars);
        setChartStatus(validBars.length ? 'ready' : 'empty');
        await evaluateSignal(validBars.map((bar) => bar.close), () => active);
      } catch {
        if (active) {
          setBars([]);
          setChartStatus('unavailable');
          setSignal(null);
          setSignalError('AI signal is unavailable until market history loads.');
        }
      }
    };
    const firstLoad = window.setTimeout(loadHistory, 0);
    const timer = window.setInterval(loadHistory, 30000);
    return () => {
      active = false;
      window.clearTimeout(firstLoad);
      window.clearInterval(timer);
    };
  }, [selected, interval, evaluateSignal]);

  const signalName = signal?.signal || '—';
  const positive = Number(quote?.changePercent || 0) >= 0;

  return (
    <main className="landing-page">
      <nav className="landing-nav">
        <div className="landing-nav-inner">
          <Link className="landing-brand" to="/" aria-label="Quantora AI home">
            <span className="quantora-mark" aria-hidden="true"><i /><b /></span>
            <span>QUANTORA <em>AI</em></span>
          </Link>
          <div className="ticker-strip" aria-label="Live market quotes">
            {WATCHLIST.map(({ symbol, market }) => {
              const item = quotes.find((entry) => entry.symbol === symbol && entry.market === market);
              const isPositive = Number(item?.changePercent || 0) >= 0;
              return (
                <button
                  type="button"
                  className="ticker-pill"
                  key={`${market}-${symbol}`}
                  onClick={() => setSelected({ symbol, market })}
                  aria-label={`${symbol} ${item ? `${item.changePercent}%` : 'quote loading'}`}
                >
                  <b>{symbol}</b>
                  <span className={item ? (isPositive ? 'positive' : 'negative') : ''}>
                    {item ? `${isPositive ? '+' : ''}${Number(item.changePercent || 0).toFixed(2)}%` : '—'}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="landing-nav-links">
            <a href="#features">Features</a>
            <a href="#ai-engine">AI Engine</a>
            <a href="#markets">Markets</a>
            <Link to={isAuthenticated ? '/terminal' : '/login'} className="landing-signin">
              {isAuthenticated ? 'Go to Terminal →' : 'Sign In'}
            </Link>
            <Link
              to={isAuthenticated ? '/terminal' : '/login'}
              state={isAuthenticated ? undefined : { mode: 'register' }}
              className="landing-account"
            >
              {isAuthenticated ? 'Open Terminal' : 'Open Free Account'}
            </Link>
          </div>
        </div>
      </nav>

      <section className="landing-hero">
        <div className="landing-hero-copy">
          <p className="eyebrow"><span /> NSE &amp; US ALGORITHMIC PAPER WORKSTATION</p>
          <h1>Trade NSE &amp; US markets with institutional speed and AI precision.</h1>
          <p className="hero-copy">
            Zero-brokerage paper execution with ₹10,00,000 + $100,000 virtual capital, real-time Yahoo Finance
            data and TradingView OHLC candlesticks, powered by a five-model FastAPI AI signal, regime, anomaly,
            and risk-guarded auto-trade engine.
          </p>
          <div className="landing-hero-actions">
            <Link to="/terminal" className="landing-primary-cta">Launch Kite Terminal <span>→</span></Link>
            <Link to="/login" state={{ mode: 'register' }} className="landing-secondary-cta">Create Free Account</Link>
          </div>
          <p className="trust-line">Real-time NSE &amp; NASDAQ quotes <i /> Instant OTP &amp; Google Sign-Up <i /> No credit card</p>
        </div>

        <div
          className="preview-stage"
          ref={previewStageRef}
          onPointerMove={tiltPreview}
          onPointerLeave={resetPreviewTilt}
          onPointerCancel={resetPreviewTilt}
        >
        <section className="live-terminal" aria-label="Interactive live market terminal preview">
          <header className="live-terminal-head">
            <div className="terminal-heading">
              <span className="terminal-status-dot" />
              <div><b>MARKET TERMINAL</b><small>{quoteStatus === 'live' ? 'LIVE MARKET DATA' : 'CONNECTING TO MARKET FEED'}</small></div>
            </div>
            <span className="terminal-market-tag">{selected.market === 'IN' ? 'NSE' : 'NASDAQ'}</span>
          </header>
          <div className="preview-symbol-tabs" role="tablist" aria-label="Preview symbols">
            {PREVIEW_SYMBOLS.map((item) => (
              <button
                type="button"
                role="tab"
                aria-selected={selected.symbol === item.symbol}
                className={selected.symbol === item.symbol ? 'selected' : ''}
                key={item.symbol}
                onClick={() => setSelected(item)}
              >{item.symbol}</button>
            ))}
          </div>
          <div className="preview-quote-row">
            <div><span className="preview-company">{quote?.name || selected.symbol}</span><b>{formatPrice(quote?.price, selected.market)}</b></div>
            <div className="preview-change">
              <span className={quote ? (positive ? 'positive' : 'negative') : 'muted'}>
                {quote ? `${positive ? '+' : ''}${Number(quote.changePercent || 0).toFixed(2)}%` : 'Quote loading'}
              </span>
              <small>LTP · {formatMarketState(quote?.marketState)}</small>
            </div>
          </div>
          <div className="preview-chart-toolbar">
            <div className="preview-timeframes">
              {TIMEFRAMES.map((frame) => (
                <button type="button" className={interval === frame ? 'active' : ''} key={frame} onClick={() => setInterval(frame)}>{frame}</button>
              ))}
            </div>
            <span className={`chart-feed-state ${chartStatus}`}>{chartStatus === 'ready' ? 'OHLC · YAHOO' : chartStatus === 'refreshing' ? 'UPDATING' : chartStatus === 'unavailable' ? 'FEED OFFLINE' : 'LOADING BARS'}</span>
          </div>
          <div className="preview-chart-frame">
            <CandlestickChart
              bars={bars}
              price={Number(quote?.price)}
              target={Number(signal?.suggestedTarget)}
              stopLoss={Number(signal?.suggestedStopLoss)}
              currency={currency}
            />
          </div>
          <footer className="preview-ai-panel">
            <div className="preview-ai-title"><span>QUANTORA AI</span><small>{signalError || 'SIGNAL ENGINE'}</small></div>
            <div className={`preview-signal-badge ${signalName.toLowerCase()}`}>{signalName}</div>
            <div className="preview-ai-metrics">
              <span>Confidence <b>{signal ? `${Math.round(signal.confidence * 100)}%` : '—'}</b></span>
              <span>SMA(5) <b>{signal?.indicators?.smaShort ?? '—'}</b></span>
              <span>RSI(14) <b>{signal?.indicators?.rsi14 ?? '—'}</b></span>
            </div>
          </footer>
        </section>
        </div>
      </section>

      <section className="market-metrics" aria-label="Platform metrics">
        {[
          ['₹10L + $100K', 'Virtual starting capital'],
          ['50+', 'Live NSE & US tickers'],
          ['< 50ms', 'FastAPI signal evaluation'],
          ['0%', 'Brokerage sandbox'],
        ].map(([value, label]) => (
          <div className="market-metric" key={label}><b>{value}</b><span>{label}</span></div>
        ))}
      </section>

      <section className="platform-section" id="features">
        <header className="section-heading">
          <p className="eyebrow">BUILT FOR SERIOUS PRACTICE</p>
          <h2>One workstation. A complete trading workflow.</h2>
          <p>From live market discovery to risk review, practice the full process without putting capital at risk.</p>
        </header>
        <div className="capability-grid">
          {[
            ['01', 'Zerodha-Style Kite Workstation', 'Dense marketwatch sidebar, instant B/S order tickets, live P&L tracking, and multi-timeframe OHLC candlesticks.'],
            ['02', 'Real Yahoo Finance Data & Fundamentals', 'Live intraday prices, 52-week ranges, P/E, ROE, margins, and analyst price targets.'],
            ['03', 'FastAPI Quant Signal Engine', 'SMA(5/15), RSI(14), ATR-based volatility, and suggested stops, targets, and position sizing.'],
            ['04', 'Risk-Guarded AI Auto-Trader', 'Paper execution controls for confidence thresholds, cooldowns, and daily max-loss limits.'],
            ['05', 'Historical Strategy Backtester', 'Test SMA/RSI rules on historical bars with win rate, max drawdown, and equity curves.'],
            ['06', 'AI Portfolio Health Doctor', 'Cross-market INR and USD exposure diagnostics, concentration warnings, and rebalance insights.'],
          ].map(([number, title, copy]) => (
            <article className="capability-card" key={number}>
              <span className="capability-number">{number}</span>
              <h3>{title}</h3>
              <p>{copy}</p>
              <span className="capability-arrow" aria-hidden="true">↗</span>
            </article>
          ))}
        </div>
      </section>

      <section className="platform-section ai-engine-section" id="ai-engine">
        <header className="section-heading">
          <p className="eyebrow">FIVE MODELS · ONE DECISION LAYER</p>
          <h2>Signals with context, not just a price prediction.</h2>
          <p>Independent model views add direction, regime, and anomaly context to the paper-trading workflow.</p>
        </header>
        <div className="ai-model-grid">
          {[
            ['01', 'XGBoost', 'Directional classification across BUY, HOLD, and SELL probabilities.', 'DIRECTION'],
            ['02', 'LightGBM', 'Fast short-horizon signal scoring for market evaluation and ranking.', 'SHORT HORIZON'],
            ['03', 'LSTM', 'A rolling candle-feature sequence for price-pattern bias and confidence.', 'SEQUENCE'],
            ['04', 'Random Forest', 'Market-regime context: trending, range-bound, or high-volatility chop.', 'REGIME'],
            ['05', 'Isolation Forest', 'Flags unusual volume, volatility, and price behavior for review.', 'ANOMALY'],
          ].map(([number, name, copy, tag]) => (
            <article className="ai-model-card" key={name}>
              <span className="capability-number">{number}</span>
              <span className="ai-model-tag">{tag}</span>
              <h3>{name}</h3>
              <p>{copy}</p>
            </article>
          ))}
        </div>
        <div className="ai-engine-link-row">
          <span>Inspect model status, compare symbols, and replay historical bars.</span>
          <Link to="/ai-lab">Explore AI Lab <span aria-hidden="true">→</span></Link>
        </div>
      </section>

      <section className="platform-section market-coverage-section" id="markets">
        <header className="section-heading">
          <p className="eyebrow">CROSS-MARKET PAPER TRADING</p>
          <h2>Practice in the markets you follow.</h2>
          <p>Separate virtual accounts and native currency views keep market context clear.</p>
        </header>
        <div className="market-coverage-grid">
          <article className="market-coverage-card">
            <span className="market-coverage-code">IN <i>·</i> NSE</span>
            <h3>India</h3>
            <p>Explore NSE quotes with a dedicated INR paper portfolio.</p>
            <b>₹10,00,000 <small>virtual capital</small></b>
            <span className="market-coverage-tickers">RELIANCE · TCS · HDFCBANK · INFY</span>
          </article>
          <article className="market-coverage-card">
            <span className="market-coverage-code">US <i>·</i> NASDAQ / NYSE</span>
            <h3>United States</h3>
            <p>Practice with US-listed equities and a separate USD paper portfolio.</p>
            <b>$100,000 <small>virtual capital</small></b>
            <span className="market-coverage-tickers">AAPL · NVDA · MSFT · AMZN</span>
          </article>
        </div>
      </section>

      <section className="landing-footer-cta">
        <div><p className="eyebrow">YOUR NEXT SESSION STARTS HERE</p><h2>Start practicing with real market data in under 30 seconds.</h2></div>
        <Link
          to={isAuthenticated ? '/terminal' : '/login'}
          state={isAuthenticated ? undefined : { mode: 'register' }}
          className="landing-primary-cta"
        >Open Free Paper Account <span>→</span></Link>
      </section>
      <footer className="landing-footer">
        <Link className="landing-brand" to="/"><span className="quantora-mark" aria-hidden="true"><i /><b /></span><span>QUANTORA <em>AI</em></span></Link>
        <span>Market data for practice and education. No live orders or brokerage services.</span>
        <div><a href="#features">Platform</a><Link to="/ai-lab">AI Lab</Link><Link to="/login">Sign In</Link><Link to="/terminal">Terminal</Link></div>
      </footer>
    </main>
  );
}
