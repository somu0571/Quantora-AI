const { WebSocketServer } = require('ws');

function attachMarketWebSocket(server, marketService) {
  const wss = new WebSocketServer({ server, path: '/ws/market' });
  const customWatchlist = {
    IN: new Set(),
    US: new Set(),
  };

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'connected', ts: Date.now() }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'subscribe' && Array.isArray(msg.symbols)) {
          const market = msg.market === 'IN' ? 'IN' : 'US';
          for (const sym of msg.symbols) {
            const clean = String(sym || '').toUpperCase().trim();
            if (clean) customWatchlist[market].add(clean);
          }
        }
      } catch {
        // Ignore malformed client WS messages
      }
    });
  });

  // Broadcast real Yahoo Finance quotes every ~5 seconds (aligned with 5s quote cache)
  const interval = setInterval(async () => {
    if (wss.clients.size === 0 || !marketService) return;

    try {
      const fetchMarket =
        marketService.getRealQuotes || marketService.getQuotes || (async () => []);
      const [inQuotes, usQuotes] = await Promise.all([
        fetchMarket('IN', Array.from(customWatchlist.IN)),
        fetchMarket('US', Array.from(customWatchlist.US)),
      ]);

      const payload = JSON.stringify({
        type: 'ticks',
        ts: Date.now(),
        quotes: { IN: inQuotes, US: usQuotes },
      });

      for (const client of wss.clients) {
        if (client.readyState === 1) {
          client.send(payload);
        }
      }
    } catch (err) {
      console.error('WS tick broadcast error:', err.message);
    }
  }, 5000);

  wss.on('close', () => clearInterval(interval));
  return wss;
}

module.exports = { attachMarketWebSocket };
