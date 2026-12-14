import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: '#0b1220',
  border: '1px solid rgba(148, 163, 184, 0.28)',
  borderRadius: '8px',
  boxShadow: '0 10px 25px rgba(0, 0, 0, 0.45)',
  color: '#f1f5f9',
  fontSize: '12px',
  fontVariantNumeric: 'tabular-nums',
};

const TOOLTIP_LABEL_STYLE = {
  color: '#94a3b8',
  marginBottom: 4,
};

const TOOLTIP_ITEM_STYLE = {
  color: '#38bdf8',
  fontWeight: 600,
};

export default function LivePriceChart({ symbol, market, history = [], currencySymbol = '₹' }) {
  if (!history.length) {
    return (
      <section className="panel chart-panel">
        <div className="chart-header">
          <h3 className="chart-title">{symbol} ({market}) Live Chart</h3>
        </div>
        <p className="empty-state">Waiting for incoming market ticks…</p>
      </section>
    );
  }

  const lastPrice = Number(history[history.length - 1].price);

  return (
    <section className="panel chart-panel">
      <div className="chart-header">
        <h3 className="chart-title">{symbol} ({market}) Live Price Stream</h3>
        <span className="chart-last-price tabular-nums">
          Last: {currencySymbol}
          {lastPrice.toFixed(2)}
        </span>
      </div>
      <div className="chart-body">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={history} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fontSize: 11, fill: '#94a3b8' }}
              axisLine={{ stroke: 'rgba(148, 163, 184, 0.18)' }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={['auto', 'auto']}
              tick={{ fontSize: 11, fill: '#94a3b8' }}
              axisLine={false}
              tickLine={false}
              width={78}
              tickFormatter={(val) => `${currencySymbol}${Number(val).toFixed(2)}`}
            />
            <Tooltip
              contentStyle={TOOLTIP_CONTENT_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
              itemStyle={TOOLTIP_ITEM_STYLE}
              cursor={{ stroke: 'rgba(56, 189, 248, 0.35)', strokeWidth: 1, strokeDasharray: '3 3' }}
              formatter={(val) => [`${currencySymbol}${Number(val).toFixed(2)}`, 'Price']}
            />
            <Line
              type="monotone"
              dataKey="price"
              stroke="#38bdf8"
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, fill: '#38bdf8', stroke: '#0f172a', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
