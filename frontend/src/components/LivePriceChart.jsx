import { useEffect, useRef } from 'react';
import { CandlestickSeries, HistogramSeries, createChart } from 'lightweight-charts';

function normalizeChartTime(timestamp) {
  const numeric = Number(timestamp);
  if (Number.isFinite(numeric)) {
    return Math.floor(numeric > 1e12 ? numeric / 1000 : numeric);
  }
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
}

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
  const historyInitializedRef = useRef(false);
  const historyLengthRef = useRef(0);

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
      layout: { background: { color: '#0f1115' }, textColor: '#8f99a8', fontSize: 11 },
      grid: { vertLines: { color: '#262b36' }, horzLines: { color: '#262b36' } },
      crosshair: { mode: 0 },
      rightPriceScale: { borderColor: '#262b36' },
      timeScale: { borderColor: '#262b36', secondsVisible: false },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: '#26a69a', downColor: '#df514c', borderUpColor: '#26a69a',
      borderDownColor: '#df514c', wickUpColor: '#26a69a', wickDownColor: '#df514c',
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
      const visibleRange = chart.timeScale().getVisibleLogicalRange();
      chart.resize(clientWidth, clientHeight);
      if (visibleRange) chart.timeScale().setVisibleLogicalRange(visibleRange);
    });
    observer.observe(containerRef.current);
    chart.resize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    return () => { observer.disconnect(); chart.remove(); };
  }, []);

  useEffect(() => {
    chartRef.current?.applyOptions({
      timeScale: { timeVisible: interval !== '1d' },
      localization: {
        priceFormatter: (value) => `${currencySymbol}${Number(value).toFixed(2)}`,
      },
    });
  }, [currencySymbol, interval]);

  useEffect(() => {
    clearPriceLines();
    latestCloseRef.current = null;
    liveCandleRef.current = null;
    historyInitializedRef.current = false;
    historyLengthRef.current = 0;
    candleRef.current?.setData([]);
    volumeRef.current?.setData([]);
    chartRef.current?.timeScale().fitContent();
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  }, [symbol, market]);

  useEffect(() => {
    if (!candleRef.current) return;
    const candleData = history.map((b) => {
      const time = normalizeChartTime(b.time);
      if (time === null) return null;
      return {
        time,
        open: Number(b.open ?? b.price),
        high: Number(b.high ?? b.price),
        low: Number(b.low ?? b.price),
        close: Number(b.close ?? b.price),
      };
    }).filter(Boolean).sort((a, b) => a.time - b.time);
    const volumeData = history.map((b) => {
      const time = normalizeChartTime(b.time);
      if (time === null) return null;
      return {
        time,
        value: Number(b.volume) || 0,
        color: Number(b.close ?? b.price) >= Number(b.open ?? b.price)
          ? 'rgba(38, 166, 154, 0.22)'
          : 'rgba(223, 81, 76, 0.22)',
      };
    }).filter(Boolean);
    const timeScale = chartRef.current?.timeScale();
    const visibleRange = historyInitializedRef.current
      ? timeScale?.getVisibleLogicalRange()
      : null;
    const wasFollowingLatest = Boolean(
      visibleRange && visibleRange.to >= Math.max(0, historyLengthRef.current - 2)
    );
    clearPriceLines();
    candleRef.current.setData(candleData);
    volumeRef.current?.setData(volumeData);
    liveCandleRef.current = candleData.length ? { ...candleData[candleData.length - 1] } : null;
    latestCloseRef.current = liveCandleRef.current?.close ?? null;
    if (candleData.length) {
      if (!historyInitializedRef.current || !visibleRange) {
        timeScale?.fitContent();
      } else if (wasFollowingLatest) {
        timeScale?.scrollToRealTime();
      } else {
        timeScale?.setVisibleLogicalRange(visibleRange);
      }
      if (!historyInitializedRef.current) {
        chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
      }
      historyInitializedRef.current = true;
    } else {
      historyInitializedRef.current = false;
    }
    historyLengthRef.current = candleData.length;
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
