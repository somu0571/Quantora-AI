from typing import List, Dict, Any
import numpy as np


def compute_sma(prices: np.ndarray, window: int) -> float | None:
    if len(prices) < window:
        return None
    return float(np.mean(prices[-window:]))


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


def generate_signal(symbol: str, market: str, prices: List[float]) -> Dict[str, Any]:
    arr = np.array(prices, dtype=float)
    last_price = float(arr[-1])

    sma_short = compute_sma(arr, 5)
    sma_long = compute_sma(arr, 15)
    rsi = compute_rsi(arr, 14)

    score = 0.0
    reasons: List[str] = []

    if sma_short is not None and sma_long is not None:
        if sma_short > sma_long:
            score += 0.45
            reasons.append(f"SMA(5) {sma_short:.2f} > SMA(15) {sma_long:.2f} (bullish trend)")
        elif sma_short < sma_long:
            score -= 0.45
            reasons.append(f"SMA(5) {sma_short:.2f} < SMA(15) {sma_long:.2f} (bearish trend)")
        else:
            reasons.append("SMA(5) and SMA(15) aligned (neutral)")
    else:
        # Fallback short-window momentum when fewer than 15 ticks are available
        lookback = min(len(arr) - 1, 5)
        if lookback > 0:
            pct_move = ((last_price - arr[-(lookback + 1)]) / arr[-(lookback + 1)]) * 100.0
            score += float(np.clip(pct_move * 0.2, -0.35, 0.35))
            reasons.append(f"{lookback}-tick momentum: {pct_move:+.2f}%")

    if rsi is not None:
        if rsi < 30.0:
            score += 0.35
            reasons.append(f"RSI(14) at {rsi:.1f} (oversold zone)")
        elif rsi > 70.0:
            score -= 0.35
            reasons.append(f"RSI(14) at {rsi:.1f} (overbought zone)")
        else:
            reasons.append(f"RSI(14) at {rsi:.1f} (neutral band)")

    if score >= 0.25:
        action = "BUY"
    elif score <= -0.25:
        action = "SELL"
    else:
        action = "HOLD"

    confidence = round(min(0.95, max(0.50, 0.50 + abs(score))), 2)

    return {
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
        },
        "rationale": reasons or ["Insufficient tick variance; holding stance."],
    }