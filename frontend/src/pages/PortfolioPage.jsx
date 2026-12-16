import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchPaperPortfolios, fetchPaperOrders, fetchPaperSetupTagStats } from '../services/paperTrading.service';
import { isUnauthorizedError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatMoney, pnlColorClass } from '../utils/currency';
import { getPositionLtp, getPositionMarketValue, getPositionPnl } from '../utils/positionPnl';
import Navbar from '../components/Navbar';

const AI_BASE = import.meta.env.VITE_AI_URL ?? (import.meta.env.PROD ? '' : 'http://127.0.0.1:8000');
const WS_BASE = (import.meta.env.VITE_WS_URL || 'ws://localhost:4000').replace(/\/$/, '');

function subscribePositionSymbols(socket, portfolios) {
  if (socket.readyState !== WebSocket.OPEN) return;
  ['IN', 'US'].forEach((market) => {
    const symbols = [...new Set(portfolios
      .filter((portfolio) => portfolio.market === market)
      .flatMap((portfolio) => (portfolio.positions || []).map((position) => position.symbol)))];
    socket.send(JSON.stringify({ type: 'subscribe', market, symbols }));
  });
}

export default function PortfolioPage() {
  const { logout } = useAuth();
  const [portfolios, setPortfolios] = useState([]);
  const [positionTickPrices, setPositionTickPrices] = useState({});
  const [orders, setOrders] = useState([]);
  const [health, setHealth] = useState(null);
  const [healthMarket, setHealthMarket] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [tagStats, setTagStats] = useState([]);
  const [tagStatsError, setTagStatsError] = useState('');
  const [portfolioError, setPortfolioError] = useState('');
  const [orderError, setOrderError] = useState('');
  const [orderFilter, setOrderFilter] = useState('ALL');
  const [market, setMarket] = useState('IN');
  const socketRef = useRef(null);
  const portfoliosRef = useRef(portfolios);
  useEffect(() => {
    portfoliosRef.current = portfolios;
  }, [portfolios]);
  useEffect(() => {
    let active = true;
    const loadPortfolios = async () => {
      try {
        const nextPortfolios = await fetchPaperPortfolios();
        if (!active) return;
        setPortfolios(nextPortfolios);
        setPortfolioError('');
        const groupedStats = await Promise.all(nextPortfolios.map(async (portfolio) => {
          const portfolioId = portfolio._id || portfolio.id;
          if (!portfolioId) return [];
          try {
            const stats = await fetchPaperSetupTagStats(portfolioId);
            return stats.map((item) => ({
              ...item,
              currency: portfolio.currency,
              market: portfolio.market,
            }));
          } catch (error) {
            if (!isUnauthorizedError(error)) {
              setTagStatsError(error.message || `Setup-tag statistics are unavailable for ${portfolio.market}.`);
            }
            return [];
          }
        }));
        if (active) {
          setTagStats(groupedStats.flat());
          setTagStatsError('');
        }
      } catch (error) {
        if (active && !isUnauthorizedError(error)) {
          setPortfolioError(error.message || 'Portfolio data is unavailable.');
        }
      }
    };
    const loadOrders = async () => {
      try {
        const nextOrders = await fetchPaperOrders();
        if (active) {
          setOrders(nextOrders);
          setOrderError('');
        }
      } catch (error) {
        if (active && !isUnauthorizedError(error)) {
          setOrderError(error.message || 'Order history is unavailable.');
        }
      }
    };
    const refresh = () => {
      loadPortfolios();
      loadOrders();
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    window.addEventListener('quantora:paper-trade-updated', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('quantora:paper-trade-updated', refresh);
    };
  }, []);

  useEffect(() => {
    const socket = new WebSocket(`${WS_BASE}/ws/market`);
    socketRef.current = socket;
    socket.onopen = () => subscribePositionSymbols(socket, portfoliosRef.current);
    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type !== 'ticks') return;
        const nextTickPrices = {};
        ['IN', 'US'].forEach((quoteMarket) => {
          (payload.quotes?.[quoteMarket] || []).forEach((quote) => {
            const price = Number(quote.price);
            if (quote.source !== 'yahoo-finance' || !Number.isFinite(price) || price <= 0) return;
            nextTickPrices[`${quoteMarket}:${quote.symbol}`] = price;
          });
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
      } catch (error) {
        console.error('Unable to process market price update:', error);
      }
    };
    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, []);

  useEffect(() => {
    const socket = socketRef.current;
    if (socket) subscribePositionSymbols(socket, portfolios);
  }, [portfolios]);

  function getLivePositionPrice(position, portfolio) {
    return getPositionLtp(position, {
      market: portfolio.market,
      tickPrices: positionTickPrices,
    });
  }

  function getPortfolioEquity(portfolio) {
    const positionValue = (portfolio.positions || []).reduce((sum, position) => (
      sum + getPositionMarketValue(position, getLivePositionPrice(position, portfolio))
    ), 0);
    return (Number(portfolio.cashBalance) || 0) + positionValue;
  }

  function getPnlSummary(portfolio) {
    const portfolioId = String(portfolio._id || portfolio.id || '');
    const realizedPnl = Number(portfolio.realizedPnl ?? orders
      .filter((order) => String(order.portfolioId) === portfolioId
        && order.status === 'FILLED'
        && order.realizedPnl != null)
      .reduce((sum, order) => sum + Number(order.realizedPnl || 0), 0));
    const unrealizedPnl = (portfolio.positions || []).reduce((sum, position) => (
      sum + getPositionPnl(position, getLivePositionPrice(position, portfolio))
    ), 0);
    const totalPnl = realizedPnl + unrealizedPnl;
    const startingCapital = Number(portfolio.startingCapital)
      || (portfolio.market === 'IN' ? 1000000 : 100000);
    const totalPnlPercent = startingCapital ? (totalPnl / startingCapital) * 100 : 0;
    return { realizedPnl, unrealizedPnl, totalPnl, totalPnlPercent };
  }

  async function analyze() {
    if (!activePortfolio) return;
    setAnalyzing(true);
    setHealthError('');
    try {
      const positions = (activePortfolio.positions || [])
        .map((position) => ({ ...position, market: activePortfolio.market }));
      const res = await fetch(`${AI_BASE}/api/v1/portfolio/analyze`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          positions,
          cashBalance: Number(activePortfolio.cashBalance) || 0,
          currency: activePortfolio.currency || (market === 'IN' ? 'INR' : 'USD'),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || data.message || 'Portfolio analysis failed.');
      setHealth(data);
      setHealthMarket(market);
    } catch (error) {
      setHealthError(error.message || 'Portfolio analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  }

  const activePortfolio = portfolios.find((portfolio) => portfolio.market === market) || null;
  const activePnl = activePortfolio ? getPnlSummary(activePortfolio) : {
    realizedPnl: 0,
    unrealizedPnl: 0,
    totalPnl: 0,
    totalPnlPercent: 0,
  };
  const activePositions = activePortfolio?.positions || [];
  const usedMargin = activePositions.reduce(
    (sum, position) => sum + Math.abs(Number(position.quantity) || 0) * (Number(position.avgBuyPrice) || 0),
    0
  );
  const closedExecutions = orders.filter((order) => (
    String(order.portfolioId) === String(activePortfolio?._id || activePortfolio?.id || '')
    && order.status === 'FILLED'
    && order.realizedPnl != null
  ));
  const wins = closedExecutions.filter((order) => Number(order.realizedPnl) > 0).length;
  const winRate = closedExecutions.length ? (wins / closedExecutions.length) * 100 : 0;
  const filteredOrders = orders
    .filter((order) => !activePortfolio || String(order.portfolioId) === String(activePortfolio._id || activePortfolio.id))
    .filter((order) => orderFilter === 'ALL' || order.side === orderFilter)
    .slice(0, 100);

  return (
    <main className="quantora-terminal app-page">
      <Navbar market={market} onMarketChange={setMarket} onLogout={logout} />
      <div className="portfolio-layout">
        <section className="portfolio-main">
          <h2>Consolidated Holdings</h2>
          <div className="portfolio-kpi-strip">
            <span>Available Cash <b>{formatMoney(activePortfolio?.cashBalance || 0, activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD'))}</b></span>
            <span>Used Margin <b>{formatMoney(usedMargin, activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD'))}</b></span>
            <span>Total Equity <b>{formatMoney(activePortfolio ? getPortfolioEquity(activePortfolio) : 0, activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD'))}</b></span>
            <span>Realized P&amp;L <b className={pnlColorClass(activePnl.realizedPnl)}>{formatMoney(activePnl.realizedPnl, activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD'))}</b></span>
            <span>Unrealized P&amp;L <b className={pnlColorClass(activePnl.unrealizedPnl)}>{formatMoney(activePnl.unrealizedPnl, activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD'))}</b></span>
            <span>Total P&amp;L <b className={pnlColorClass(activePnl.totalPnl)}>{formatMoney(activePnl.totalPnl, activePortfolio?.currency || (market === 'IN' ? 'INR' : 'USD'))}<small>{activePnl.totalPnlPercent >= 0 ? '+' : ''}{activePnl.totalPnlPercent.toFixed(2)}%</small></b></span>
            <span>Wins <b>{wins}</b></span>
            <span>Win Rate <b>{winRate.toFixed(2)}%</b></span>
          </div>
          {portfolioError && <p className="form-error portfolio-error">{portfolioError}</p>}
          <div className="portfolio-cards-grid">
            {portfolios.map((p) => {
              const pnl = getPnlSummary(p);
              const positionsForCard = p.positions || [];
              return (
                <article className={`portfolio-card ${p.market === market ? 'active' : ''}`} key={p._id || p.id || p.market}>
                  <header className="portfolio-card-header">
                    <div className="portfolio-card-identity">
                      <b>{p.market === 'IN' ? 'India Paper Portfolio' : 'US Paper Portfolio'}</b>
                      <span>{p.market} · {p.currency}</span>
                    </div>
                    <div className={`portfolio-total-pnl ${pnlColorClass(pnl.totalPnl)}`}>
                      <span>Total P&amp;L</span>
                      <b>{formatMoney(pnl.totalPnl, p.currency)}</b>
                      <small>{pnl.totalPnlPercent >= 0 ? '+' : ''}{pnl.totalPnlPercent.toFixed(2)}%</small>
                    </div>
                  </header>
                  <div className="portfolio-summary">
                    <span>Available Cash <b>{formatMoney(p.cashBalance, p.currency)}</b></span>
                    <span>Equity <b>{formatMoney(getPortfolioEquity(p), p.currency)}</b></span>
                    <span>Realized P&amp;L <b className={pnlColorClass(pnl.realizedPnl)}>{formatMoney(pnl.realizedPnl, p.currency)}</b></span>
                    <span>Unrealized P&amp;L <b className={pnlColorClass(pnl.unrealizedPnl)}>{formatMoney(pnl.unrealizedPnl, p.currency)}</b></span>
                  </div>
                  {positionsForCard.length ? (
                    <div className="portfolio-table-wrap">
                      <table>
                        <thead><tr><th>Symbol</th><th>Qty</th><th>Avg</th><th>LTP</th><th>P&amp;L</th><th>Stop / Target</th><th>Setup</th></tr></thead>
                        <tbody>
                          {positionsForCard.map((position) => {
                            const ltp = getLivePositionPrice(position, p);
                            const positionPnl = getPositionPnl(position, ltp);
                            return (
                              <tr key={position._id || `${p.market}-${position.symbol}`}>
                                <td>{position.symbol}</td>
                                <td>{position.quantity}</td>
                                <td>{formatMoney(position.avgBuyPrice, p.currency)}</td>
                                <td>{formatMoney(ltp, p.currency)}</td>
                                <td className={pnlColorClass(positionPnl)}>{formatMoney(positionPnl, p.currency)}</td>
                                <td>{position.stopLoss == null ? '—' : formatMoney(position.stopLoss, p.currency)} / {position.target == null ? '—' : formatMoney(position.target, p.currency)}</td>
                                <td>{position.setupTag || '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="portfolio-empty">
                      <span>0 open positions in this market.</span>
                      <Link to="/terminal">Open the terminal →</Link>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <section className="tag-performance-panel">
            <h3>Setup tag performance</h3>
            {tagStatsError && <p className="form-error">{tagStatsError}</p>}
            {tagStats.length ? (
              <table>
                <thead><tr><th>Market</th><th>Setup</th><th>Trades</th><th>Wins</th><th>Realized P&amp;L</th><th>Win Rate</th></tr></thead>
                <tbody>{tagStats.map((item) => (
                  <tr key={`${item.market}-${item.setupTag}`}>
                    <td>{item.market}</td><td>{item.setupTag}</td><td>{item.trades}</td><td>{item.wins}</td>
                    <td className={pnlColorClass(item.realizedPnl)}>{formatMoney(item.realizedPnl, item.currency || 'USD')}</td>
                    <td>{Number(item.winRate).toFixed(2)}%</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : !tagStatsError && <p>Filled tagged exits will appear here with win rate and realized P&amp;L.</p>}
          </section>
        </section>
        <aside className="health-panel">
          <h2>AI Portfolio Health Doctor</h2>
          <button className="btn-primary" onClick={analyze} disabled={!activePortfolio || analyzing}>
            {analyzing ? 'Analyzing…' : 'Analyze Portfolio'}
          </button>
          {healthError && <p className="form-error">{healthError}</p>}
          {health && healthMarket === market ? (
            <div className="portfolio-health-results">
              <b className="health-score">{health.diversificationScore}% diversified</b>
              {(health.concentrationWarnings || []).map((warning) => <p className="warning" key={warning}>{warning}</p>)}
              {(health.rebalancingSuggestions || []).map((suggestion) => <p key={suggestion}>{suggestion}</p>)}
            </div>
          ) : <p className="health-intro">Run an analysis to receive concise concentration warnings and rebalancing tips for {market}.</p>}
          <div className="order-book-heading">
            <h3>Order Book</h3>
            <div className="order-book-filters">
              {['ALL', 'BUY', 'SELL'].map((filter) => (
                <button key={filter} className={orderFilter === filter ? 'active' : ''} onClick={() => setOrderFilter(filter)}>
                  {filter === 'ALL' ? 'All' : filter}
                </button>
              ))}
            </div>
          </div>
          {orderError && <p className="form-error">{orderError}</p>}
          <div className="order-book">
            <div className="order-book-row order-book-header"><span>Side</span><span>Symbol</span><span>Qty</span><span>Status</span></div>
            {filteredOrders.map((order) => (
              <div className="order-book-row" key={order._id}>
                <b className={order.side === 'BUY' ? 'positive' : 'negative'}>{order.side}</b>
                <span>{order.symbol}</span>
                <span>{order.quantity}</span>
                <span>{order.status}</span>
              </div>
            ))}
            {!filteredOrders.length && <p className="order-book-empty">No {orderFilter === 'ALL' ? '' : `${orderFilter} `}orders for {market}.</p>}
          </div>
        </aside>
      </div>
    </main>
  );
}
