import { useEffect, useRef } from 'react';
import { CandlestickSeries, HistogramSeries, createChart } from 'lightweight-charts';

export default function LivePriceChart({
  symbol, market, history = [], currencySymbol = '₹', aiSignal = null,
  avgEntry = null, tick = null, interval = '15m', loading = false,
}) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const candleRef = useRef(null);
  const volumeRef = useRef(null);
  const priceLinesRef = useRef([]);
  const latestCloseRef = useRef(null);
  const liveCandleRef = useRef(null);

  function clearPriceLines() {
    if (candleRef.current) {
      priceLinesRef.current.forEach((line) => candleRef.current.removePriceLine(line));
    }
    priceLinesRef.current = [];
  }

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const chart = createChart(containerRef.current, {
      width: containerRef.current.clientWidth,
      height: containerRef.current.clientHeight,
      layout: { background: { color: '#0f1115' }, textColor: '#8a8a8a', fontSize: 11 },
      grid: { vertLines: { color: '#1c2028' }, horzLines: { color: '#1c2028' } },
      crosshair: { mode: 0 },
      rightPriceScale: { borderColor: '#2a2a2a' },
      timeScale: { borderColor: '#2a2a2a', timeVisible: interval !== '1d', secondsVisible: false },
      localization: { priceFormatter: (value) => `${currencySymbol}${Number(value).toFixed(2)}` },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: '#26a69a', downColor: '#ef5350', borderUpColor: '#26a69a',
      borderDownColor: '#ef5350', wickUpColor: '#26a69a', wickDownColor: '#ef5350',
      priceLineVisible: true,
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false,
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.88, bottom: 0 } });
    chartRef.current = chart;
    candleRef.current = candles;
    volumeRef.current = volume;
    const observer = new ResizeObserver(() => {
      if (!containerRef.current) return;
      const { clientWidth, clientHeight } = containerRef.current;
      if (!clientWidth || !clientHeight) return;
      chart.resize(clientWidth, clientHeight);
      chart.timeScale().fitContent();
    });
    observer.observe(containerRef.current);
    chart.resize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    chart.timeScale().fitContent();
    return () => { observer.disconnect(); chart.remove(); };
  }, [currencySymbol, interval]);

  useEffect(() => {
    clearPriceLines();
    latestCloseRef.current = null;
    liveCandleRef.current = null;
    candleRef.current?.setData([]);
    volumeRef.current?.setData([]);
    chartRef.current?.timeScale().fitContent();
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  }, [symbol, market]);

  useEffect(() => {
    if (!candleRef.current) return;
    const candleData = history.map((b) => ({
      time: b.time,
      open: Number(b.open ?? b.price),
      high: Number(b.high ?? b.price),
      low: Number(b.low ?? b.price),
      close: Number(b.close ?? b.price),
    })).sort((a, b) => a.time - b.time);
    const volumeData = history.map((b) => ({
      time: b.time,
      value: Number(b.volume) || 0,
      color: Number(b.close ?? b.price) >= Number(b.open ?? b.price)
        ? 'rgba(38, 166, 154, 0.22)'
        : 'rgba(239, 83, 80, 0.22)',
    }));
    clearPriceLines();
    candleRef.current.setData(candleData);
    volumeRef.current?.setData(volumeData);
    liveCandleRef.current = candleData.length ? { ...candleData[candleData.length - 1] } : null;
    latestCloseRef.current = liveCandleRef.current?.close ?? null;
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    chartRef.current?.timeScale().fitContent();
  }, [history]);

  useEffect(() => {
    if (!candleRef.current) return;
    clearPriceLines();
    const latestClose = latestCloseRef.current;
    if (!Number.isFinite(latestClose) || latestClose <= 0) return;
    const isInActiveRange = (value) => {
      const price = Number(value);
      return Number.isFinite(price) && price >= latestClose * 0.65 && price <= latestClose * 1.35;
    };
    const lines = [
      {
        value: aiSignal?.suggestedTarget,
        color: '#26a69a',
        lineStyle: 2,
        title: 'AI Target',
      },
      {
        value: aiSignal?.suggestedStopLoss,
        color: '#df514c',
        lineStyle: 2,
        title: 'AI Stop-Loss',
      },
      {
        value: avgEntry,
        color: '#387ed1',
        lineStyle: 1,
        title: 'Avg Entry',
      },
    ];
    priceLinesRef.current = lines
      .filter((line) => isInActiveRange(line.value))
      .map((line) => candleRef.current.createPriceLine({
        price: Number(line.value),
        color: line.color,
        lineWidth: 1,
        lineStyle: line.lineStyle,
        axisLabelVisible: true,
        title: line.title,
      }));
    chartRef.current?.timeScale().fitContent();
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  }, [aiSignal, avgEntry, history, symbol, market, currencySymbol, interval]);

  useEffect(() => {
    if (
      !tick
      || tick.symbol !== symbol
      || (tick.market && tick.market !== market)
      || !candleRef.current
      || !liveCandleRef.current
      || !Number.isFinite(Number(tick.price))
    ) return;
    const price = Number(tick.price);
    const candle = liveCandleRef.current;
    const updatedCandle = {
      time: candle.time,
      open: candle.open,
      high: Math.max(candle.high, price),
      low: Math.min(candle.low, price),
      close: price,
    };
    candleRef.current.update(updatedCandle);
    liveCandleRef.current = updatedCandle;
    latestCloseRef.current = price;
  }, [market, symbol, tick]);

  const tickStatus = tick?.symbol === symbol && (!tick.market || tick.market === market)
    ? 'LIVE TICK'
    : '';

  return (
    <div className="kite-chart-wrap">
      <div className="chart-toolbar">
        <span>{symbol} · {market} · {interval.toUpperCase()}</span>
        {tickStatus && <span className="chart-tick-status">{tickStatus}</span>}
        <button onClick={() => chartRef.current?.timeScale().fitContent()}>Fit</button>
      </div>
      <div ref={containerRef} className="lightweight-chart">
        {!history.length && <div className="chart-empty">{loading ? 'Loading Yahoo Finance…' : 'Waiting for market data…'}</div>}
      </div>
    </div>
  );
}
