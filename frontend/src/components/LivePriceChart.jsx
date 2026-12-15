import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: '#1e1e1e',
  border: '1px solid #2a2a2a',
  borderRadius: '2px',
  boxShadow: 'none',
  color: '#e0e0e0',
  fontSize: '12px',
  padding: '6px 10px',
  fontVariantNumeric: 'tabular-nums',
};

const TOOLTIP_LABEL_STYLE = {
  color: '#8a8a8a',
  marginBottom: 2,
  fontSize: '11px',
};

const TOOLTIP_ITEM_STYLE = {
  color: '#387ed1',
  fontWeight: 600,
  padding: 0,
};

export default function LivePriceChart({
  symbol,
  market,
  history = [],
  currencySymbol = '₹',
  loading = false,
}) {
  if (!history.length) {
    return (
      <div className="kite-chart-wrap kite-chart-empty">
        <div className="kite-chart-meta">
          <span className="kite-chart-label">
            {symbol} ({market}) · 15m Intraday
          </span>
          <span className="kite-chart-bars tabular-nums">0 bars</span>
        </div>
        <div className="kite-chart-placeholder">
          {loading ? 'Loading Yahoo Finance price series…' : 'Waiting for market data…'}
        </div>
      </div>
    );
  }

  return (
    <div className="kite-chart-wrap">
      <div className="kite-chart-meta">
        <span className="kite-chart-label">
          {symbol} ({market}) · 15m Intraday &amp; Live Stream
        </span>
        <span className="kite-chart-bars tabular-nums">{history.length} bars</span>
      </div>
      <div className="kite-chart-body">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={history} margin={{ top: 8, right: 12, bottom: 2, left: 4 }}>
            <defs>
              <linearGradient id="kitePriceFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#387ed1" stopOpacity={0.18} />
                <stop offset="100%" stopColor="#387ed1" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="2 2" stroke="#262626" vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 11, fill: '#8a8a8a' }}
              axisLine={{ stroke: '#2a2a2a' }}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis
              domain={['auto', 'auto']}
              tick={{ fontSize: 11, fill: '#8a8a8a' }}
              axisLine={false}
              tickLine={false}
              width={74}
              tickFormatter={(val) => `${currencySymbol}${Number(val).toFixed(2)}`}
            />
            <Tooltip
              contentStyle={TOOLTIP_CONTENT_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
              itemStyle={TOOLTIP_ITEM_STYLE}
              cursor={{ stroke: '#387ed1', strokeWidth: 1, strokeDasharray: '2 2' }}
              formatter={(val) => [`${currencySymbol}${Number(val).toFixed(2)}`, 'LTP']}
            />
            <Area
              type="monotone"
              dataKey="price"
              stroke="#387ed1"
              strokeWidth={1.75}
              fill="url(#kitePriceFill)"
              dot={false}
              activeDot={{ r: 3.5, fill: '#387ed1', stroke: '#121212', strokeWidth: 1.5 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
