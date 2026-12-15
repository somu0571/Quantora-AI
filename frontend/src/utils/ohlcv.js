export function normalizeOhlcvCandles(bars) {
  return (Array.isArray(bars) ? bars : []).reduce((candles, bar) => {
    const close = Number(bar?.close ?? bar?.price);
    if (!Number.isFinite(close) || close <= 0) return candles;
    const rawOpen = Number(bar.open);
    const open = Number.isFinite(rawOpen) && rawOpen > 0 ? rawOpen : close;
    const rawHigh = Number(bar.high);
    const rawLow = Number(bar.low);
    const high = Math.max(close, open, Number.isFinite(rawHigh) && rawHigh > 0 ? rawHigh : close);
    const low = Math.min(close, open, Number.isFinite(rawLow) && rawLow > 0 ? rawLow : close);
    const volume = Number(bar.volume);
    candles.push({
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? Math.max(0, volume) : 0,
    });
    return candles;
  }, []);
}
