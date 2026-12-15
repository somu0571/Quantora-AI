import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchQuotes } from '../services/market.service';
import { formatMoney } from '../utils/currency';

const WS_URL = (import.meta.env.VITE_WS_URL || 'ws://localhost:4000').replace(/\/$/, '');

export default function Navbar({
  market = 'IN',
  onMarketChange = () => {},
  symbol,
  quote,
  feedStatus,
  onLogout,
}) {
  const { user, logout: contextLogout } = useAuth();
  const { pathname } = useLocation();
  const [marketQuote, setMarketQuote] = useState(null);
  const [localFeedStatus, setLocalFeedStatus] = useState('connecting');
  const tickerSymbol = symbol || (market === 'IN' ? 'RELIANCE' : 'AAPL');
  const activeQuote = quote || marketQuote;
  const activeRoute = pathname === '/ai-lab' ? '/ai-lab' : pathname === '/portfolio' ? '/portfolio' : '/terminal';
  const firstName = user?.name?.trim().split(/\s+/)[0] || 'Trader';
  const initial = firstName.slice(0, 1).toUpperCase();
  const connected = (feedStatus || localFeedStatus) === 'live';
  const logout = onLogout || contextLogout;

  useEffect(() => {
    let active = true;
    const refresh = () => {
      fetchQuotes(market, [tickerSymbol])
        .then((quotes) => {
          if (active) setMarketQuote(quotes.find((item) => item.symbol === tickerSymbol) || null);
        })
        .catch(() => {
          if (active) setMarketQuote(null);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [market, tickerSymbol]);

  useEffect(() => {
    if (feedStatus !== undefined) return undefined;
    const socket = new WebSocket(`${WS_URL}/ws/market`);
    socket.onopen = () => setLocalFeedStatus('live');
    socket.onmessage = () => setLocalFeedStatus('live');
    socket.onerror = () => setLocalFeedStatus('connecting');
    socket.onclose = () => setLocalFeedStatus('connecting');
    return () => socket.close();
  }, [feedStatus]);

  return (
    <nav className="workstation-navbar">
      <div className="navbar-market-cluster">
        <Link className="navbar-brand" to="/terminal" aria-label="Quantora terminal">
          <span className="navbar-brand-mark" aria-hidden="true"><i /><b /></span>
          <span>QUANTORA</span>
        </Link>
        <span className="navbar-divider" />
        <div className="navbar-ticker">
          <b>{tickerSymbol}</b>
          <span>{activeQuote ? formatMoney(activeQuote.price, market === 'IN' ? 'INR' : 'USD') : '—'}</span>
          <em className={Number(activeQuote?.changePercent || 0) >= 0 ? 'positive' : 'negative'}>
            {activeQuote ? `${Number(activeQuote.changePercent || 0) >= 0 ? '+' : ''}${Number(activeQuote.changePercent || 0).toFixed(2)}%` : '—'}
          </em>
          <small>{market === 'IN' ? 'NSE' : 'NASDAQ'}</small>
        </div>
        <div className="navbar-market-switch" aria-label="Select market">
          <button type="button" className={market === 'IN' ? 'active' : ''} onClick={() => onMarketChange('IN')}>IN <span>NSE</span></button>
          <button type="button" className={market === 'US' ? 'active' : ''} onClick={() => onMarketChange('US')}>US <span>NASDAQ</span></button>
        </div>
      </div>

      <div className="navbar-route-tabs">
        <Link className={activeRoute === '/terminal' ? 'active' : ''} to="/terminal">Terminal</Link>
        <Link className={activeRoute === '/ai-lab' ? 'active' : ''} to="/ai-lab">AI Lab &amp; Backtest</Link>
        <Link className={activeRoute === '/portfolio' ? 'active' : ''} to="/portfolio">Portfolio</Link>
      </div>

      <div className="navbar-user-cluster">
        <span className={`navbar-feed ${connected ? 'connected' : ''}`}>
          <i />{connected ? 'LIVE' : 'CONNECTING'}
        </span>
        <span className="navbar-user-greeting"><i>{initial}</i><span>Hi, <b>{firstName}</b></span></span>
        <button type="button" className="navbar-logout" onClick={logout}>Logout</button>
      </div>
    </nav>
  );
}
