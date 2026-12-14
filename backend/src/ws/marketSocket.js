const { WebSocketServer } = require('ws');

function attachMarketWebSocket(server, marketService) {
  const wss = new WebSocketServer({ server, path: '/ws/market' });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'connected', ts: Date.now() }));
  });

  // Broadcast updated quotes every 1.5s
  const interval = setInterval(async () => {
    if (wss.clients.size === 0) return;

    try {
      const [inQuotes, usQuotes] = await Promise.all([
        marketService.getQuotes ? marketService.getQuotes('IN') : [],
        marketService.getQuotes ? marketService.getQuotes('US') : [],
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
  }, 1500);

  wss.on('close', () => clearInterval(interval));
  return wss;
}

module.exports = { attachMarketWebSocket };