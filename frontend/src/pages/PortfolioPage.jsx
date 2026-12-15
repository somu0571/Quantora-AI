import { useEffect, useState } from 'react';
import { fetchPaperPortfolios, fetchPaperOrders, fetchPaperSetupTagStats } from '../services/paperTrading.service';
import { isUnauthorizedError } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatMoney, pnlColorClass } from '../utils/currency';
import Navbar from '../components/Navbar';

const AI_BASE = import.meta.env.VITE_AI_URL || 'http://127.0.0.1:8000';

export default function PortfolioPage() {
  const { logout } = useAuth();
  const [portfolios, setPortfolios] = useState([]);
  const [orders, setOrders] = useState([]);
  const [health, setHealth] = useState(null);
  const [tagStats, setTagStats] = useState([]);
  const [tagStatsError, setTagStatsError] = useState('');
  const [market, setMarket] = useState('IN');
  useEffect(() => {
    let active = true;
    let setupStatsLoaded = false;
    const loadPortfolios = async () => {
      try {
        const nextPortfolios = await fetchPaperPortfolios();
        if (!active) return;
        setPortfolios(nextPortfolios);
        if (setupStatsLoaded) return;
        setupStatsLoaded = true;
        const groupedStats = await Promise.all(nextPortfolios.map(async (portfolio) => {
          const portfolioId = portfolio._id || portfolio.id;
          if (!portfolioId) return [];
          const stats = await fetchPaperSetupTagStats(portfolioId);
          return stats.map((item) => ({
            ...item,
            currency: portfolio.currency,
            market: portfolio.market,
          }));
        }));
        if (active) setTagStats(groupedStats.flat());
      } catch (error) {
        if (active && !isUnauthorizedError(error)) {
          setTagStatsError(error.message || 'Portfolio or setup-tag data is unavailable.');
        }
      }
    };
    loadPortfolios();
    const timer = window.setInterval(loadPortfolios, 10000);
    fetchPaperOrders().then((nextOrders) => {
      if (active) setOrders(nextOrders);
    }).catch(() => {});
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  function getPnlSummary(portfolio) {
    const portfolioId = String(portfolio._id || portfolio.id || '');
    const realizedPnl = Number(portfolio.realizedPnl ?? orders
      .filter((order) => String(order.portfolioId) === portfolioId
        && order.side === 'SELL'
        && order.status === 'FILLED'
        && order.realizedPnl != null)
      .reduce((sum, order) => sum + Number(order.realizedPnl || 0), 0));
    const unrealizedPnl = Number(portfolio.unrealizedPnl ?? (portfolio.positions || [])
      .reduce((sum, position) => sum + Number(position.unrealizedPnl || 0), 0));
    const totalPnl = Number(portfolio.totalPnl ?? realizedPnl + unrealizedPnl);
    const startingCapital = Number(portfolio.startingCapital)
      || (portfolio.market === 'IN' ? 1000000 : 100000);
    const totalPnlPercent = Number(portfolio.totalPnlPercent)
      || (startingCapital ? (totalPnl / startingCapital) * 100 : 0);
    return { realizedPnl, unrealizedPnl, totalPnl, totalPnlPercent };
  }

  async function analyze() {
    const positions = portfolios.flatMap((p) => p.positions.map((x) => ({ ...x, market: p.market })));
    const cashBalance = portfolios.reduce((sum, p) => sum + Number(p.cashBalance || 0), 0);
    const res = await fetch(`${AI_BASE}/api/v1/portfolio/analyze`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positions, cashBalance, currency: 'USD' }),
    });
    if (res.ok) setHealth(await res.json());
  }
  return (
    <main className="quantora-terminal app-page">
      <Navbar market={market} onMarketChange={setMarket} onLogout={logout} />
      <div className="portfolio-layout">
        <section>
          <h2>Consolidated Holdings</h2>
          {portfolios.map((p) => {
            const pnl = getPnlSummary(p);
            return <article className="portfolio-card" key={p._id}>
            <header className="portfolio-card-header">
              <div className="portfolio-card-identity"><b>{p.name}</b><span>{p.market} · {p.currency}</span></div>
              <div className={`portfolio-total-pnl ${pnlColorClass(pnl.totalPnl)}`}>
                <span>Total P&amp;L</span>
                <b>{formatMoney(pnl.totalPnl, p.currency)}</b>
                <small>{pnl.totalPnlPercent >= 0 ? '+' : ''}{pnl.totalPnlPercent.toFixed(2)}%</small>
              </div>
            </header>
            <div className="portfolio-summary">
              <span>Cash <b>{formatMoney(p.cashBalance, p.currency)}</b></span>
              <span>Equity <b>{formatMoney(p.totalEquity, p.currency)}</b></span>
              <span>Realized P&amp;L <b className={pnlColorClass(pnl.realizedPnl)}>{formatMoney(pnl.realizedPnl, p.currency)}</b></span>
              <span>Unrealized P&amp;L <b className={pnlColorClass(pnl.unrealizedPnl)}>{formatMoney(pnl.unrealizedPnl, p.currency)}</b></span>
            </div>
            <table><thead><tr><th>Symbol</th><th>Qty</th><th>Avg</th><th>LTP</th><th>P&amp;L</th><th>Stop / Target</th><th>Setup</th></tr></thead><tbody>
              {p.positions.map((x) => <tr key={x._id}><td>{x.symbol}</td><td>{x.quantity}</td><td>{formatMoney(x.avgBuyPrice, p.currency)}</td><td>{formatMoney(x.currentPrice, p.currency)}</td><td className={x.unrealizedPnl >= 0 ? 'positive' : 'negative'}>{formatMoney(x.unrealizedPnl, p.currency)}</td><td>{x.stopLoss == null ? '—' : formatMoney(x.stopLoss, p.currency)} / {x.target == null ? '—' : formatMoney(x.target, p.currency)}</td><td>{x.setupTag || '—'}</td></tr>)}
            </tbody></table>
          </article>;
          })}
          <section className="tag-performance-panel">
            <h3>Setup tag performance</h3>
            {tagStatsError && <p className="form-error">{tagStatsError}</p>}
            {tagStats.length ? (
              <table>
                <thead><tr><th>Market</th><th>Setup</th><th>Trades</th><th>Wins</th><th>Realized P&amp;L</th><th>Win Rate</th></tr></thead>
                <tbody>{tagStats.map((item) => (
                  <tr key={`${item.market}-${item.setupTag}`}>
                    <td>{item.market}</td><td>{item.setupTag}</td><td>{item.trades}</td><td>{item.wins}</td>
                    <td className={item.realizedPnl >= 0 ? 'positive' : 'negative'}>{formatMoney(item.realizedPnl, item.currency || 'USD')}</td>
                    <td>{Number(item.winRate).toFixed(2)}%</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : !tagStatsError && <p>Filled tagged exits will appear here with win rate and realized P&amp;L.</p>}
          </section>
        </section>
        <aside className="health-panel">
          <h2>AI Portfolio Health Doctor</h2>
          <button className="btn-primary" onClick={analyze}>Analyze Portfolio</button>
          {health ? <><b className="health-score">{health.diversificationScore}% diversified</b>
            {health.concentrationWarnings.map((w) => <p className="warning" key={w}>{w}</p>)}
            {health.rebalancingSuggestions.map((s) => <p key={s}>{s}</p>)}</> : <p>Run an analysis to receive concentration warnings and rebalancing tips.</p>}
          <h3>Order Book</h3>
          <div className="order-book">{orders.slice(0, 20).map((o) => <div key={o._id}><b className={o.side === 'BUY' ? 'positive' : 'negative'}>{o.side}</b><span>{o.symbol}</span><span>{o.quantity}</span><span>{o.status}</span></div>)}</div>
        </aside>
      </div>
    </main>
  );
}
