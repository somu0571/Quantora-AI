from typing import List, Dict, Any
import numpy as np
from app.features import build_feature_frame, feature_summary
from app.models import run_model_ensemble


def compute_sma(prices: np.ndarray, window: int) -> float | None:
    if len(prices) < window:
        return None
    return float(np.mean(prices[-window:]))


def compute_ema_series(prices: np.ndarray, period: int) -> np.ndarray:
    values = np.full(len(prices), np.nan, dtype=float)
    if len(prices) < period:
        return values

    values[period - 1] = float(np.mean(prices[:period]))
    multiplier = 2.0 / (period + 1)
    for index in range(period, len(prices)):
        values[index] = (prices[index] - values[index - 1]) * multiplier + values[index - 1]
    return values


def compute_rsi_dispersion(prices: np.ndarray, period: int = 14, window: int = 20) -> float | None:
    start = max(period, len(prices) - window)
    values = [
        compute_rsi(prices[:end], period)
        for end in range(start + 1, len(prices) + 1)
    ]
    valid_values = [value for value in values if value is not None]
    if len(valid_values) < 2:
        return None
    return float(np.std(valid_values))


def compute_rsi(prices: np.ndarray, period: int = 14) -> float | None:
    if len(prices) <= period:
        return None
    deltas = np.diff(prices[-(period + 1) :])
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)

    avg_gain = float(np.mean(gains))
    avg_loss = float(np.mean(losses))

    if avg_loss == 0.0:
        return 100.0 if avg_gain > 0 else 50.0

    rs = avg_gain / avg_loss
    return float(100.0 - (100.0 / (1.0 + rs)))


def generate_signal(
    symbol: str,
    market: str,
    prices: List[float],
    candles: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    candle_rows, feature_data = build_feature_frame(prices, candles)
    arr = np.asarray([candle["close"] for candle in candle_rows], dtype=float)
    last_price = float(arr[-1])

    sma_short = compute_sma(arr, 5)
    sma_long = compute_sma(arr, 15)
    rsi = compute_rsi(arr, 14)
    ema9_series = compute_ema_series(arr, 9)
    ema21_series = compute_ema_series(arr, 21)
    ema9 = float(ema9_series[-1]) if not np.isnan(ema9_series[-1]) else None
    ema21 = float(ema21_series[-1]) if not np.isnan(ema21_series[-1]) else None

    ema12_series = compute_ema_series(arr, 12)
    ema26_series = compute_ema_series(arr, 26)
    macd_line_series = ema12_series - ema26_series
    macd_line_series[np.isnan(ema26_series)] = np.nan
    macd_values = macd_line_series[~np.isnan(macd_line_series)]
    macd_signal_values = compute_ema_series(macd_values, 9)
    macd_line = float(macd_values[-1]) if len(macd_values) else None
    macd_signal = (
        float(macd_signal_values[-1])
        if len(macd_signal_values) and not np.isnan(macd_signal_values[-1])
        else None
    )
    macd_histogram = macd_line - macd_signal if macd_line is not None and macd_signal is not None else None
    vwap_proxy = float(np.mean(arr))
    prior_window = arr[-21:-1]
    prior_window_high = float(np.max(prior_window)) if len(prior_window) else None
    prior_window_low = float(np.min(prior_window)) if len(prior_window) else None

    score = 0.0
    reasons: List[str] = []
    structured_reasons: List[Dict[str, Any]] = []

    if sma_short is not None and sma_long is not None:
        if sma_short > sma_long:
            score += 0.45
            reasons.append(f"SMA(5) {sma_short:.2f} > SMA(15) {sma_long:.2f} (bullish trend)")
            structured_reasons.append({"code": "sma_bullish", "category": "trend", "message": reasons[-1], "value": round(sma_short - sma_long, 4)})
        elif sma_short < sma_long:
            score -= 0.45
            reasons.append(f"SMA(5) {sma_short:.2f} < SMA(15) {sma_long:.2f} (bearish trend)")
            structured_reasons.append({"code": "sma_bearish", "category": "trend", "message": reasons[-1], "value": round(sma_short - sma_long, 4)})
        else:
            reasons.append("SMA(5) and SMA(15) aligned (neutral)")
            structured_reasons.append({"code": "sma_neutral", "category": "trend", "message": reasons[-1], "value": 0.0})
    else:
        # Fallback short-window momentum when fewer than 15 ticks are available
        lookback = min(len(arr) - 1, 5)
        if lookback > 0:
            pct_move = ((last_price - arr[-(lookback + 1)]) / arr[-(lookback + 1)]) * 100.0
            score += float(np.clip(pct_move * 0.2, -0.35, 0.35))
            reasons.append(f"{lookback}-tick momentum: {pct_move:+.2f}%")
            structured_reasons.append({"code": "short_window_momentum", "category": "momentum", "message": reasons[-1], "value": round(pct_move, 4)})

    if rsi is not None:
        if rsi < 30.0:
            score += 0.35
            reasons.append(f"RSI(14) at {rsi:.1f} (oversold zone)")
            structured_reasons.append({"code": "rsi_oversold", "category": "momentum", "message": reasons[-1], "value": round(rsi, 2)})
        elif rsi > 70.0:
            score -= 0.35
            reasons.append(f"RSI(14) at {rsi:.1f} (overbought zone)")
            structured_reasons.append({"code": "rsi_overbought", "category": "momentum", "message": reasons[-1], "value": round(rsi, 2)})
        else:
            reasons.append(f"RSI(14) at {rsi:.1f} (neutral band)")
            structured_reasons.append({"code": "rsi_neutral", "category": "momentum", "message": reasons[-1], "value": round(rsi, 2)})

    if score >= 0.25:
        action = "BUY"
    elif score <= -0.25:
        action = "SELL"
    else:
        action = "HOLD"

    confidence = min(0.95, max(0.50, 0.50 + abs(score)))

    momentum = float(((arr[-1] / arr[-6] - 1) * 100) if len(arr) >= 6 else 0)
    diffs = np.abs(np.diff(arr[-15:])) if len(arr) > 1 else np.array([0.0])
    atr = float(np.mean(diffs)) if len(diffs) else 0.0
    volatility = float(np.std(arr[-20:]) / last_price * 100) if last_price else 0
    volatility_regime = "LOW" if volatility < 1 else "HIGH" if volatility >= 3 else "NORMAL"
    ma_spread_pct = abs(ema9 - ema21) / abs(last_price) * 100 if ema9 is not None and ema21 is not None and last_price else None
    rsi_dispersion = compute_rsi_dispersion(arr)
    atr_ratio_pct = atr / abs(last_price) * 100 if last_price else None

    if (
        atr_ratio_pct is not None
        and rsi_dispersion is not None
        and ma_spread_pct is not None
        and atr_ratio_pct >= 2.0
        and rsi_dispersion >= 3.0
        and ma_spread_pct < 0.75
    ):
        regime = "HIGH_VOL_CHOP"
    elif ma_spread_pct is not None and ma_spread_pct >= 0.5:
        regime = "TRENDING"
    else:
        regime = "RANGE_BOUND"

    structured_reasons.append({
        "code": f"regime_{regime.lower()}",
        "category": "regime",
        "message": f"Market regime classified as {regime}.",
        "value": ma_spread_pct,
    })
    if macd_line is not None and macd_signal is not None:
        macd_code = "macd_bullish" if macd_line > macd_signal else "macd_bearish" if macd_line < macd_signal else "macd_neutral"
        structured_reasons.append({
            "code": macd_code,
            "category": "momentum",
            "message": f"MACD line {macd_line:.4f} is {'above' if macd_line > macd_signal else 'below' if macd_line < macd_signal else 'aligned with'} its signal {macd_signal:.4f}.",
            "value": round(macd_histogram, 4),
        })
    if regime == "HIGH_VOL_CHOP":
        confidence *= 0.8
        structured_reasons.append({
            "code": "high_vol_chop_confidence_haircut",
            "category": "confidence",
            "message": "Confidence reduced by 20% because the market is highly volatile and choppy.",
            "value": 0.8,
        })
    confidence = round(confidence, 2)
    stop_loss = round(last_price - atr * 1.5, 2) if action == "BUY" else round(last_price + atr * 1.5, 2)
    target = round(last_price + atr * 2.5, 2) if action == "BUY" else round(last_price - atr * 2.5, 2)

    result = {
        "symbol": symbol.upper(),
        "market": market.upper(),
        "lastPrice": round(last_price, 2),
        "signal": action,
        "confidence": confidence,
        "indicators": {
            "smaShort": round(sma_short, 2) if sma_short is not None else None,
            "smaLong": round(sma_long, 2) if sma_long is not None else None,
            "rsi14": round(rsi, 2) if rsi is not None else None,
            "sampleCount": int(len(arr)),
            "ema9": round(ema9, 4) if ema9 is not None else None,
            "ema21": round(ema21, 4) if ema21 is not None else None,
            "macdLine": round(macd_line, 4) if macd_line is not None else None,
            "macdSignal": round(macd_signal, 4) if macd_signal is not None else None,
            "macdHistogram": round(macd_histogram, 4) if macd_histogram is not None else None,
            "vwapProxy": round(vwap_proxy, 4),
            "vwapProxyMethod": "unweighted mean of supplied closing prices",
            "priorWindowHigh": round(prior_window_high, 4) if prior_window_high is not None else None,
            "priorWindowLow": round(prior_window_low, 4) if prior_window_low is not None else None,
            "priorWindowSize": int(len(prior_window)),
            "maSpreadPct": round(ma_spread_pct, 4) if ma_spread_pct is not None else None,
            "rsiDispersion": round(rsi_dispersion, 4) if rsi_dispersion is not None else None,
            "atrRatioPct": round(atr_ratio_pct, 4) if atr_ratio_pct is not None else None,
            "atr14": round(float(feature_data["atr_14_raw"][-1]), 4),
            "atr14Pct": round(float(feature_data["atr_14_pct"][-1]) * 100, 4),
            "rollingVolatility": round(float(feature_data["rolling_volatility"][-1]) * 100, 4),
            "highLowRangeRatio": round(float(feature_data["high_low_range_ratio"][-1]) * 100, 4),
            "relativeVolume": round(float(feature_data["relative_volume"][-1]), 4),
            "vwapDistance": round(float(feature_data["vwap_distance"][-1]) * 100, 4),
            "returns": {
                str(period): round(float(feature_data[f"return_{period}"][-1]) * 100, 4)
                for period in (1, 3, 5, 15)
            },
        },
        "rationale": reasons or ["Insufficient tick variance; holding stance."],
        "reasons": structured_reasons,
        "regime": regime,
        "momentum": round(momentum, 2),
        "atr": round(atr, 2),
        "volatilityRegime": volatility_regime,
        "suggestedStopLoss": stop_loss,
        "suggestedTarget": target,
        "recommendedQty": 0,
        "featureSummary": feature_summary(feature_data),
    }
    if any(candle["volume"] > 0 for candle in candle_rows):
        result["indicators"]["vwapProxy"] = round(float(feature_data["vwap"][-1]), 4)
        result["indicators"]["vwapProxyMethod"] = "volume-weighted typical price"

    models, ensemble_signal, ensemble_confidence, ensemble_regime = run_model_ensemble(
        feature_data,
        arr,
        action,
        confidence,
        regime,
    )
    result["models"] = models
    result["signal"] = ensemble_signal
    result["confidence"] = ensemble_confidence
    result["regime"] = ensemble_regime
    result["suggestedStopLoss"] = round(
        last_price - atr * 1.5 if ensemble_signal == "BUY" else last_price + atr * 1.5,
        2,
    )
    result["suggestedTarget"] = round(
        last_price + atr * 2.5 if ensemble_signal == "BUY" else last_price - atr * 2.5,
        2,
    )
    if any(
        models[name]["available"]
        for name in ("xgboost", "lightgbm", "lstm")
    ):
        result["rationale"].append(
            f"Model ensemble selected {ensemble_signal} with {round(ensemble_confidence * 100)}% confidence."
        )
    anomaly = models["isolation_forest_anomaly"]
    if anomaly["is_anomaly"]:
        result["rationale"].append(
            f"Unusual market activity detected (anomaly score {anomaly['anomaly_score']:.2f})."
        )
        result["reasons"].append({
            "code": "isolation_forest_anomaly",
            "category": "anomaly",
            "message": "Recent price, volatility, or volume behavior is unusual.",
            "value": anomaly["anomaly_score"],
        })
    if models["random_forest_regime"]["available"]:
        result["reasons"].append({
            "code": "random_forest_regime",
            "category": "regime",
            "message": (
                f"Random Forest regime: {ensemble_regime} "
                f"({models['random_forest_regime']['confidence']:.0%} confidence)."
            ),
            "value": models["random_forest_regime"]["confidence"],
        })
    return result


def backtest(payload: Dict[str, Any]) -> Dict[str, Any]:
    prices = np.asarray(payload["prices"], dtype=float)
    short_window = max(2, int(payload.get("shortWindow", 5)))
    long_window = max(short_window + 1, int(payload.get("longWindow", 15)))
    buy_rsi = float(payload.get("rsiBuyThreshold", 35))
    sell_rsi = float(payload.get("rsiSellThreshold", 65))
    atr_multiplier = payload.get("atrMultiplier")
    if atr_multiplier is not None:
        atr_multiplier = float(atr_multiplier)
        if not np.isfinite(atr_multiplier) or atr_multiplier <= 0:
            raise ValueError("atrMultiplier must be a finite positive number")
    cash = float(payload.get("initialCapital", 100000))
    shares = 0.0
    entry_price = None
    entry_atr = None
    equity_curve = []
    trades = []
    peak = cash
    max_drawdown = 0.0

    for i in range(long_window, len(prices)):
        window = prices[max(0, i - long_window):i + 1]
        short_ma = compute_sma(window, short_window)
        long_ma = compute_sma(window, long_window)
        rsi = compute_rsi(window, 14)
        price = float(prices[i])
        if shares == 0 and short_ma and long_ma and short_ma > long_ma and rsi is not None and rsi < buy_rsi:
            shares = cash / price
            cash = 0
            trade = {"type": "BUY", "price": round(price, 2), "index": i}
            if atr_multiplier is not None:
                entry_price = price
                entry_atr = float(np.mean(np.abs(np.diff(window)))) if len(window) > 1 else 0.0
                trade["atrStopPrice"] = round(entry_price - entry_atr * atr_multiplier, 2)
            trades.append(trade)
        elif shares > 0:
            atr_stop_price = (
                entry_price - entry_atr * atr_multiplier
                if atr_multiplier is not None and entry_price is not None and entry_atr is not None
                else None
            )
            hit_atr_stop = atr_stop_price is not None and price <= atr_stop_price
            technical_exit = short_ma and long_ma and (
                short_ma < long_ma or (rsi is not None and rsi > sell_rsi)
            )
            if hit_atr_stop or technical_exit:
                cash = shares * price
                shares = 0
                trade = {"type": "SELL", "price": round(price, 2), "index": i}
                if hit_atr_stop:
                    trade["exitReason"] = "ATR_STOP"
                    trade["atrStopPrice"] = round(atr_stop_price, 2)
                trades.append(trade)
                entry_price = None
                entry_atr = None
        equity = cash + shares * price
        equity_curve.append({"index": i, "equity": round(equity, 2)})
        peak = max(peak, equity)
        max_drawdown = max(max_drawdown, (peak - equity) / peak * 100 if peak else 0)

    final_equity = cash + shares * float(prices[-1])
    wins = sum(1 for i in range(1, len(trades)) if trades[i]["type"] == "SELL" and trades[i]["price"] > trades[i - 1]["price"])
    sells = sum(1 for t in trades if t["type"] == "SELL")
    result = {
        "netReturnPct": round((final_equity / float(payload.get("initialCapital", 100000)) - 1) * 100, 2),
        "totalTrades": len(trades),
        "winRatePct": round(wins / sells * 100, 2) if sells else 0,
        "maxDrawdownPct": round(max_drawdown, 2),
        "finalEquity": round(final_equity, 2),
        "equityCurve": equity_curve,
        "trades": trades,
    }
    if atr_multiplier is not None:
        result["atrMultiplier"] = atr_multiplier
    return result


def analyze_portfolio(payload: Dict[str, Any]) -> Dict[str, Any]:
    positions = payload.get("positions", [])
    values = []
    sectors = {}
    for position in positions:
        quantity = float(position.get("quantity", 0))
        current = float(position.get("currentPrice") or position.get("avgBuyPrice") or 0)
        value = quantity * current
        values.append(value)
        sector = position.get("sector") or "Unclassified"
        sectors[sector] = sectors.get(sector, 0) + value
    total = sum(values) + float(payload.get("cashBalance", 0))
    concentration = sum((v / total) ** 2 for v in values) if total else 0
    diversification = round(max(0, min(100, (1 - concentration) * 100)), 2)
    warnings = []
    suggestions = []
    for sector, value in sorted(sectors.items(), key=lambda item: item[1], reverse=True):
        weight = value / total * 100 if total else 0
        if weight >= 35:
            warnings.append(f"{sector} concentration is {weight:.1f}%")
            suggestions.append(f"Reduce {sector} exposure or add uncorrelated assets")
    if total and float(payload.get("cashBalance", 0)) / total < 0.05:
        suggestions.append("Increase cash reserve to at least 5% for rebalance flexibility")
    if not suggestions:
        suggestions.append("Portfolio is reasonably diversified; maintain a periodic rebalance schedule")
    return {
        "diversificationScore": diversification,
        "concentrationWarnings": warnings,
        "rebalancingSuggestions": suggestions,
    }