import { useEffect, useState } from 'react';
import { fetchSymbolHistory } from '../services/market.service';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';
import LivePriceChart from '../components/LivePriceChart';
import { formatMoney, pnlColorClass } from '../utils/currency';
import { normalizeOhlcvCandles } from '../utils/ohlcv';
import { fetchPaperPortfolios, fetchPaperSetupTagStats } from '../services/paperTrading.service';
import { isUnauthorizedError } from '../services/api';

const AI_BASE = import.meta.env.VITE_AI_URL ?? (import.meta.env.PROD ? '' : 'http://127.0.0.1:8000');

export default function AiLabPage() {
  const { logout } = useAuth();
  const [symbol, setSymbol] = useState('RELIANCE');
  const [market, setMarket] = useState('IN');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [log, setLog] = useState([]);
  const [shortWindow, setShortWindow] = useState(5);
  const [longWindow, setLongWindow] = useState(15);
  const [rsiBuyThreshold, setRsiBuyThreshold] = useState(35);
  const [rsiSellThreshold, setRsiSellThreshold] = useState(65);
  const [atrMultiplier, setAtrMultiplier] = useState(1.5);
  const [comparisons, setComparisons] = useState([]);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [replayBars, setReplayBars] = useState([]);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [tagStats, setTagStats] = useState([]);
  const [tagStatsError, setTagStatsError] = useState('');
  const [modelStatus, setModelStatus] = useState(null);
  const [modelStatusError, setModelStatusError] = useState('');
  const [diagnosticMode, setDiagnosticMode] = useState('symbols');
  const [diagnostics, setDiagnostics] = useState([]);
  const [diagnosticLoading, setDiagnosticLoading] = useState(false);
  const [diagnosticError, setDiagnosticError] = useState('');
  useEffect(() => {
    let active = true;
    fetch(`${AI_BASE}/api/v1/models/status`)
      .then(async (response) => {
        if (!response.ok) throw new Error('Model status is unavailable.');
        return response.json();
      })
      .then((status) => {
        if (active) {
          setModelStatus(status);
          setModelStatusError('');
        }
      })
      .catch((error) => {
        if (active) setModelStatusError(error.message || 'Model status is unavailable.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let loadingStats = false;
    const refreshTagStats = async () => {
      if (loadingStats) return;
      loadingStats = true;
      try {
        const portfolios = await fetchPaperPortfolios();
        const groupedStats = await Promise.all(portfolios.map(async (portfolio) => {
          const portfolioId = portfolio._id || portfolio.id;
          if (!portfolioId) return [];
          const stats = await fetchPaperSetupTagStats(portfolioId);
          return stats.map((item) => ({ ...item, currency: portfolio.currency, market: portfolio.market }));
        }));
        if (active) {
          setTagStats(groupedStats.flat());
          setTagStatsError('');
        }
      } catch (error) {
        if (active && !isUnauthorizedError(error)) {
          setTagStatsError(error.message || 'Setup-tag stats are unavailable.');
        }
      } finally {
        loadingStats = false;
      }
    };
    refreshTagStats();
    const timer = window.setInterval(refreshTagStats, 10000);
    window.addEventListener('quantora:paper-trade-updated', refreshTagStats);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('quantora:paper-trade-updated', refreshTagStats);
    };
  }, []);
  function changeMarket(nextMarket) {
    setMarket(nextMarket);
    setSymbol(nextMarket === 'IN' ? 'RELIANCE' : 'AAPL');
    setResult(null);
    setComparisons([]);
    setReplayBars([]);
    setReplayPlaying(false);
    setDiagnostics([]);
    setDiagnosticError('');
  }

  async function getBacktest(bars, config) {
    const prices = bars
      .map((bar) => Number(bar.close ?? bar.price))
      .filter((value) => Number.isFinite(value) && value > 0);
    const res = await fetch(`${AI_BASE}/api/v1/backtest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol,
        market,
        prices,
        ...config,
        initialCapital: market === 'IN' ? 1000000 : 100000,
      }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || body.error || 'Backtest service unavailable');
    }
    return res.json();
  }

  async function runBacktest() {
    if (longWindow <= shortWindow) {
      setError('SMA Slow must be greater than SMA Fast.');
      return;
    }
    setLoading(true);
    setError('');
    setReplayPlaying(false);
    try {
      const bars = await fetchSymbolHistory(symbol, market, 120);
      const data = await getBacktest(bars, { shortWindow, longWindow, rsiBuyThreshold, rsiSellThreshold, atrMultiplier });
      setResult(data);
      setReplayBars(bars);
      setReplayIndex(0);
      setLog((prev) => [{ time: new Date().toLocaleTimeString(), text: `${symbol} backtest completed` }, ...prev].slice(0, 20));
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  async function compareStrategies() {
    if (longWindow <= shortWindow) {
      setError('SMA Slow must be greater than SMA Fast.');
      return;
    }
    setComparisonLoading(true);
    setError('');
    try {
      const bars = await fetchSymbolHistory(symbol, market, 120);
      const variants = [
        { name: 'Current', shortWindow, longWindow, rsiBuyThreshold, rsiSellThreshold, atrMultiplier },
        { name: 'Trend', shortWindow: 8, longWindow: 21, rsiBuyThreshold: 40, rsiSellThreshold: 60, atrMultiplier: 1.25 },
        { name: 'Conservative', shortWindow: 5, longWindow: 20, rsiBuyThreshold: 30, rsiSellThreshold: 70, atrMultiplier: 1.75 },
      ];
      const rows = await Promise.all(variants.map(async (config) => {
        const { name, ...parameters } = config;
        return { name, config, result: await getBacktest(bars, parameters) };
      }));
      setComparisons(rows);
      setLog((prev) => [{ time: new Date().toLocaleTimeString(), text: `${symbol}: compared ${rows.length} parameter sets` }, ...prev].slice(0, 20));
    } catch (err) {
      setError(err.message || 'Strategy comparison failed.');
    } finally {
      setComparisonLoading(false);
    }
  }

  async function runModelDiagnostics() {
    const selectedSymbol = symbol.trim().toUpperCase();
    if (!selectedSymbol) {
      setDiagnosticError('Enter a symbol before running model diagnostics.');
      return;
    }
    const cases = diagnosticMode === 'lookbacks'
      ? [40, 80, 120].map((limit) => ({ symbol: selectedSymbol, limit }))
      : [...new Set([
        selectedSymbol,
        ...(market === 'IN' ? ['RELIANCE', 'TCS', 'INFY'] : ['AAPL', 'MSFT', 'NVDA']),
      ])].slice(0, 4).map((caseSymbol) => ({ symbol: caseSymbol, limit: 120 }));
    setDiagnosticLoading(true);
    setDiagnosticError('');
    try {
      const rows = await Promise.all(cases.map(async ({ symbol: caseSymbol, limit }) => {
        try {
          const bars = await fetchSymbolHistory(caseSymbol, market, limit);
          const candles = normalizeOhlcvCandles(bars);
          if (candles.length < 2) throw new Error('Not enough OHLC history.');
          const response = await fetch(`${AI_BASE}/api/v1/signals/evaluate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              symbol: caseSymbol,
              market,
              prices: candles.map((candle) => candle.close),
              candles,
            }),
          });
          if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            throw new Error(body.detail || body.error || 'Signal evaluation failed.');
          }
          const result = await response.json();
          return {
            symbol: caseSymbol,
            bars: candles.length,
            requestedBars: limit,
            signal: result.signal,
            confidence: result.confidence,
            regime: result.regime,
            models: result.models || {},
          };
        } catch (error) {
          return { symbol: caseSymbol, requestedBars: limit, error: error.message || 'Evaluation failed.' };
        }
      }));
      setDiagnostics(rows);
    } catch (error) {
      setDiagnosticError(error.message || 'Model diagnostics failed.');
    } finally {
      setDiagnosticLoading(false);
    }
  }

  useEffect(() => {
    if (!replayPlaying || !replayBars.length || replayIndex >= replayBars.length - 1) return undefined;
    const timer = window.setInterval(() => {
      const nextIndex = Math.min(replayIndex + 1, replayBars.length - 1);
      setReplayIndex(nextIndex);
      if (nextIndex >= replayBars.length - 1) setReplayPlaying(false);
    }, Math.max(50, 1000 / replaySpeed));
    return () => window.clearInterval(timer);
  }, [replayBars.length, replayIndex, replayPlaying, replaySpeed]);

  const replayBar = replayBars[replayIndex];
  const replayHistory = replayBars.slice(0, replayIndex + 1);
  const replayCurrency = market === 'IN' ? '₹' : '$';
  const startingCapital = market === 'IN' ? 1000000 : 100000;
  const replayTimestamp = replayBar
    ? Number.isFinite(Number(replayBar.time))
      ? new Date(Number(replayBar.time) * 1000).toLocaleString()
      : new Date(replayBar.time).toLocaleString()
    : '';
  function toggleReplay() {
    if (replayPlaying) {
      setReplayPlaying(false);
      return;
    }
    if (replayIndex >= replayBars.length - 1) setReplayIndex(0);
    setReplayPlaying(true);
  }

  return (
    <main className="quantora-terminal app-page">
      <Navbar market={market} onMarketChange={changeMarket} onLogout={logout} />
      <div className="lab-layout">
        <section className="lab-controls">
          <h2>Strategy Backtester</h2>
          <label>Market<select value={market} onChange={(e) => changeMarket(e.target.value)}><option>IN</option><option>US</option></select></label>
          <label>Symbol<input value={symbol} onChange={(e) => { setSymbol(e.target.value.toUpperCase()); setDiagnostics([]); }} /></label>
          <div className="lab-param-grid">
            <label>SMA Fast<input type="number" min="2" max="50" value={shortWindow} onChange={(event) => setShortWindow(Math.max(2, Number(event.target.value) || 2))} /></label>
            <label>SMA Slow<input type="number" min="3" max="100" value={longWindow} onChange={(event) => setLongWindow(Math.max(3, Number(event.target.value) || 3))} /></label>
            <label>RSI Buy<input type="number" min="5" max="50" value={rsiBuyThreshold} onChange={(event) => setRsiBuyThreshold(Number(event.target.value) || 5)} /></label>
            <label>RSI Sell<input type="number" min="50" max="95" value={rsiSellThreshold} onChange={(event) => setRsiSellThreshold(Number(event.target.value) || 50)} /></label>
            <label>ATR Multiplier<input type="number" min="0.25" max="5" step="0.25" value={atrMultiplier} onChange={(event) => setAtrMultiplier(Math.max(0.25, Number(event.target.value) || 0.25))} /></label>
          </div>
          <button className="btn-primary" onClick={runBacktest} disabled={loading}>{loading ? 'Running…' : 'Run Backtest'}</button>
          <button className="lab-compare-button" onClick={compareStrategies} disabled={comparisonLoading}>{comparisonLoading ? 'Comparing…' : 'Compare Strategies'}</button>
          {error && <div className="form-error">{error}</div>}
        </section>
        <section className="lab-results">
          <section className="lab-model-panel">
            <h3>Model Runtime &amp; Weights</h3>
            {modelStatusError && <p className="form-error">{modelStatusError}</p>}
            {modelStatus ? (
              <>
                <p>
                  {modelStatus.feature_count} shared OHLCV features · LSTM window {modelStatus.sequence_window} bars.
                  Tree models fit on the supplied history per evaluation; LSTM uses optional configured pretrained weights.
                </p>
                <div className="lab-model-status-grid">
                  {[
                    ['XGBoost', modelStatus.models?.xgboost],
                    ['LightGBM', modelStatus.models?.lightgbm],
                    ['LSTM', modelStatus.models?.lstm],
                    ['Random Forest Regime', modelStatus.models?.random_forest_regime],
                    ['Isolation Forest', modelStatus.models?.isolation_forest_anomaly],
                  ].map(([label, status]) => (
                    <div className="lab-model-status-card" key={label}>
                      <b>{label}</b>
                      <span className={status?.installed && status?.status !== 'fallback' ? 'model-status-ready' : 'model-status-fallback'}>
                        {status?.status || 'status unknown'}
                      </span>
                      <small>
                        {label === 'LSTM'
                          ? status?.weights_available ? 'Pretrained checkpoint loaded' : status?.reason || 'No checkpoint loaded'
                          : status?.weights || (status?.installed ? 'Runtime available' : 'Optional dependency missing')}
                      </small>
                    </div>
                  ))}
                </div>
              </>
            ) : !modelStatusError && <p>Loading model runtime status…</p>}
          </section>
          <section className="lab-diagnostics-panel">
            <h3>Signal &amp; Regime Diagnostics</h3>
            <div className="lab-diagnostics-controls">
              <span>Compare</span>
              <select value={diagnosticMode} onChange={(event) => { setDiagnosticMode(event.target.value); setDiagnostics([]); }}>
                <option value="symbols">Symbols · 120 bars</option>
                <option value="lookbacks">Lookbacks · active symbol</option>
              </select>
              <button onClick={runModelDiagnostics} disabled={diagnosticLoading}>
                {diagnosticLoading ? 'Evaluating…' : 'Run Comparison'}
              </button>
            </div>
            {diagnosticError && <p className="form-error">{diagnosticError}</p>}
            {diagnostics.length > 0 && (
              <div className="lab-diagnostics-table-wrap">
                <table className="lab-diagnostics-table">
                  <thead>
                    <tr>
                      <th>{diagnosticMode === 'symbols' ? 'Symbol' : 'Bars'}</th>
                      <th>Samples</th><th>Signal</th><th>Confidence</th><th>RF Regime</th>
                      <th>XGBoost</th><th>LightGBM</th><th>LSTM</th><th>Anomaly</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diagnostics.map((row) => (
                      <tr key={`${row.symbol}-${row.requestedBars}`}>
                        <td>{diagnosticMode === 'symbols' ? row.symbol : row.requestedBars}</td>
                        {row.error ? (
                          <td colSpan="8">{row.error}</td>
                        ) : (
                          <>
                            <td>{row.bars}</td>
                            <td>{row.signal}</td>
                            <td>{Math.round(Number(row.confidence || 0) * 100)}%</td>
                            <td>{row.models.random_forest_regime?.regime || row.regime}</td>
                            <td>{row.models.xgboost?.signal || '—'}</td>
                            <td>{row.models.lightgbm?.signal || '—'}</td>
                            <td>{row.models.lstm?.bias || row.models.lstm?.signal || '—'}</td>
                            <td>{row.models.isolation_forest_anomaly?.is_anomaly ? 'FLAG' : 'Clear'}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {diagnostics.filter((row) => !row.error).map((row) => {
              const weightGroups = [
                ['XGBoost', row.models.xgboost?.feature_importance],
                ['LightGBM', row.models.lightgbm?.feature_importance],
                ['Random Forest', row.models.random_forest_regime?.feature_importance],
              ].filter(([, weights]) => Array.isArray(weights) && weights.length > 0);
              if (!weightGroups.length) return null;
              return (
                <details className="lab-feature-weights" key={`weights-${row.symbol}-${row.requestedBars}`}>
                  <summary>{row.symbol} · {row.requestedBars} bars · fitted feature importance weights</summary>
                  <div>
                    {weightGroups.map(([name, weights]) => (
                      <p key={name}>
                        <b>{name}</b>
                        {weights.map((item) => `${item.feature} ${Number(item.weight).toFixed(3)}`).join(' · ')}
                      </p>
                    ))}
                  </div>
                </details>
              );
            })}
          </section>
          {result ? <>
            <div className="metrics-grid">
              <Metric label="Net return" value={`${result.netReturnPct}%`} />
              <Metric label="Total trades" value={result.totalTrades} />
              <Metric label="Win rate" value={`${result.winRatePct}%`} />
              <Metric label="Max drawdown" value={`${result.maxDrawdownPct}%`} />
              <Metric label="Final equity" value={result.finalEquity} />
              <Metric label="Net P&L" value={formatMoney(Number(result.finalEquity) - startingCapital, replayCurrency === '₹' ? 'INR' : 'USD')} />
            </div>
            <div className="equity-chart">{result.equityCurve.map((p, i) => <i key={i} style={{ height: `${20 + (p.equity / result.finalEquity) * 60}%` }} />)}</div>
          </> : <div className="empty-panel">Configure and run a strategy to generate an equity curve.</div>}
          {comparisons.length > 0 && (
            <section className="comparison-panel">
              <h3>Strategy comparison</h3>
              <div className="comparison-table-wrap">
                <table>
                  <thead><tr><th>Variant</th><th>Net P&amp;L</th><th>Win Rate</th><th>Max Drawdown</th><th>Trades</th><th>SMA / RSI / ATR</th></tr></thead>
                  <tbody>{comparisons.map(({ name, config, result: backtest }) => (
                    <tr key={name}>
                      <td><b>{name}</b></td>
                      <td className={Number(backtest.finalEquity) >= startingCapital ? 'positive' : 'negative'}>{formatMoney(Number(backtest.finalEquity) - startingCapital, replayCurrency === '₹' ? 'INR' : 'USD')}</td>
                      <td>{backtest.winRatePct}%</td>
                      <td>{backtest.maxDrawdownPct}%</td>
                      <td>{backtest.totalTrades}</td>
                      <td>{config.shortWindow}/{config.longWindow} · {config.rsiBuyThreshold}/{config.rsiSellThreshold} · {config.atrMultiplier}x</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}
          <section className="replay-panel">
            <div className="replay-heading">
              <div><h3>Historical Replay</h3><span>{replayBars.length ? `${replayIndex + 1} / ${replayBars.length} bars` : 'Run a backtest to load historical bars'}</span></div>
              <div className="replay-controls">
                <button disabled={!replayBars.length} onClick={() => setReplayIndex((index) => Math.max(0, index - 1))}>‹</button>
                <button disabled={!replayBars.length} onClick={toggleReplay}>{replayPlaying ? 'Pause' : 'Play'}</button>
                <button disabled={!replayBars.length} onClick={() => setReplayIndex((index) => Math.min(replayBars.length - 1, index + 1))}>›</button>
                <select value={replaySpeed} onChange={(event) => setReplaySpeed(Number(event.target.value))}>
                  {[1, 5, 20].map((speed) => <option key={speed} value={speed}>{speed}x</option>)}
                </select>
              </div>
            </div>
            {replayBars.length > 0 && (
              <>
                <LivePriceChart symbol={symbol} market={market} history={replayHistory} interval="15m" currencySymbol={replayCurrency} />
                <input className="replay-scrubber" type="range" min="0" max={replayBars.length - 1} value={replayIndex} onChange={(event) => { setReplayPlaying(false); setReplayIndex(Number(event.target.value)); }} aria-label="Replay bar" />
                {replayBar && <div className="replay-ohlc"><span>{replayTimestamp}</span><span>O {replayBar.open}</span><span>H {replayBar.high}</span><span>L {replayBar.low}</span><span>C {replayBar.close ?? replayBar.price}</span></div>}
              </>
            )}
          </section>
          <h3>Execution audit feed</h3>
          <div className="audit-feed">{log.map((item, i) => <div key={i}><span>{item.time}</span>{item.text}</div>)}</div>
          <section className="tag-performance-panel lab-tag-performance">
            <h3>Setup tag performance</h3>
            {tagStatsError && <p className="form-error">{tagStatsError}</p>}
            {tagStats.length ? (
              <div className="comparison-table-wrap">
                <table>
                  <thead><tr><th>Market</th><th>Setup</th><th>Trades</th><th>Win Rate</th><th>Realized P&amp;L</th></tr></thead>
                  <tbody>{tagStats.map((item) => (
                    <tr key={`${item.market}-${item.setupTag}`}>
                      <td>{item.market}</td><td>{item.setupTag}</td><td>{item.trades}</td><td>{Number(item.winRate).toFixed(2)}%</td>
                      <td className={pnlColorClass(item.realizedPnl)}>{formatMoney(item.realizedPnl, item.currency || 'USD')}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : !tagStatsError && <p>Filled tagged exits populate setup-level outcomes here.</p>}
          </section>
        </section>
      </div>
    </main>
  );
}
function Metric({ label, value }) { return <div><span>{label}</span><b>{value}</b></div>; }
