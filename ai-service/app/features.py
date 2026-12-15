from typing import Any, Dict, Iterable, List, Sequence, Tuple

import numpy as np


FEATURE_COLUMNS = (
    "return_1",
    "return_3",
    "return_5",
    "return_15",
    "sma_5_distance",
    "sma_15_distance",
    "ema_9_distance",
    "ema_21_distance",
    "macd_line",
    "macd_signal",
    "macd_histogram",
    "vwap_distance",
    "rsi_14",
    "atr_14_pct",
    "rolling_volatility",
    "high_low_range_ratio",
    "relative_volume",
)


def _finite(value: Any, default: float = 0.0) -> float:
    try:
        result = float(value)
    except (TypeError, ValueError):
        return default
    return result if np.isfinite(result) else default


def normalize_candles(
    prices: Sequence[float],
    candles: Iterable[Dict[str, Any]] | None = None,
) -> List[Dict[str, float]]:
    normalized = []
    for candle in candles or []:
        close = _finite(candle.get("close"), -1.0)
        if close <= 0:
            continue
        open_price = _finite(candle.get("open"), close)
        high = max(_finite(candle.get("high"), close), open_price, close)
        low = min(_finite(candle.get("low"), close), open_price, close)
        normalized.append({
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": max(0.0, _finite(candle.get("volume"), 0.0)),
        })

    if len(normalized) >= 2:
        return normalized

    return [
        {
            "open": float(price),
            "high": float(price),
            "low": float(price),
            "close": float(price),
            "volume": 0.0,
        }
        for price in prices
    ]


def _rolling_mean(values: np.ndarray, window: int) -> np.ndarray:
    result = np.full(len(values), np.nan, dtype=float)
    for index in range(window - 1, len(values)):
        result[index] = float(np.mean(values[index - window + 1:index + 1]))
    return result


def _ema(values: np.ndarray, period: int) -> np.ndarray:
    if not len(values):
        return np.array([], dtype=float)
    result = np.empty(len(values), dtype=float)
    result[0] = values[0]
    multiplier = 2.0 / (period + 1)
    for index in range(1, len(values)):
        result[index] = (values[index] - result[index - 1]) * multiplier + result[index - 1]
    return result


def _rsi(values: np.ndarray, period: int = 14) -> np.ndarray:
    result = np.full(len(values), 50.0, dtype=float)
    for index in range(period, len(values)):
        changes = np.diff(values[index - period:index + 1])
        average_gain = float(np.mean(np.maximum(changes, 0.0)))
        average_loss = float(np.mean(np.maximum(-changes, 0.0)))
        if average_loss == 0:
            result[index] = 100.0 if average_gain > 0 else 50.0
        else:
            result[index] = 100.0 - 100.0 / (1.0 + average_gain / average_loss)
    return result


def build_feature_frame(
    prices: Sequence[float],
    candles: Iterable[Dict[str, Any]] | None = None,
) -> Tuple[List[Dict[str, float]], Dict[str, np.ndarray]]:
    rows = normalize_candles(prices, candles)
    open_prices = np.asarray([row["open"] for row in rows], dtype=float)
    highs = np.asarray([row["high"] for row in rows], dtype=float)
    lows = np.asarray([row["low"] for row in rows], dtype=float)
    closes = np.asarray([row["close"] for row in rows], dtype=float)
    volumes = np.asarray([row["volume"] for row in rows], dtype=float)
    safe_closes = np.maximum(np.abs(closes), 1e-12)
    count = len(closes)

    def returns(period: int) -> np.ndarray:
        result = np.zeros(count, dtype=float)
        if count > period:
            result[period:] = closes[period:] / np.where(
                np.abs(closes[:-period]) > 1e-12,
                closes[:-period],
                1e-12,
            ) - 1.0
        return result

    sma5 = _rolling_mean(closes, 5)
    sma15 = _rolling_mean(closes, 15)
    ema9 = _ema(closes, 9)
    ema21 = _ema(closes, 21)
    ema12 = _ema(closes, 12)
    ema26 = _ema(closes, 26)
    macd_line = ema12 - ema26
    macd_signal = _ema(macd_line, 9)
    macd_histogram = macd_line - macd_signal

    typical_price = (highs + lows + closes) / 3.0
    cumulative_volume = np.cumsum(volumes)
    weighted_sum = np.cumsum(typical_price * volumes)
    fallback_vwap = np.cumsum(closes) / np.arange(1, count + 1)
    vwap = np.divide(
        weighted_sum,
        cumulative_volume,
        out=fallback_vwap.copy(),
        where=cumulative_volume > 0,
    )

    previous_close = np.concatenate(([closes[0]], closes[:-1]))
    true_range = np.maximum(
        highs - lows,
        np.maximum(np.abs(highs - previous_close), np.abs(lows - previous_close)),
    )
    atr14 = _rolling_mean(true_range, 14)
    atr14 = np.nan_to_num(atr14, nan=0.0, posinf=0.0, neginf=0.0)
    one_bar_returns = returns(1)
    rolling_volatility = np.full(count, 0.0, dtype=float)
    for index in range(19, count):
        rolling_volatility[index] = float(np.std(one_bar_returns[index - 19:index + 1]))
    rolling_mean_volume = _rolling_mean(volumes, 20)
    relative_volume = np.divide(
        volumes,
        rolling_mean_volume,
        out=np.ones(count, dtype=float),
        where=np.isfinite(rolling_mean_volume) & (rolling_mean_volume > 0),
    )

    features = {
        "return_1": one_bar_returns,
        "return_3": returns(3),
        "return_5": returns(5),
        "return_15": returns(15),
        "sma_5_distance": np.nan_to_num((closes - sma5) / safe_closes, nan=0.0),
        "sma_15_distance": np.nan_to_num((closes - sma15) / safe_closes, nan=0.0),
        "ema_9_distance": (closes - ema9) / safe_closes,
        "ema_21_distance": (closes - ema21) / safe_closes,
        "macd_line": macd_line / safe_closes,
        "macd_signal": macd_signal / safe_closes,
        "macd_histogram": macd_histogram / safe_closes,
        "vwap_distance": (closes - vwap) / np.maximum(np.abs(vwap), 1e-12),
        "rsi_14": _rsi(closes),
        "atr_14": atr14,
        "atr_14_pct": atr14 / safe_closes,
        "rolling_volatility": rolling_volatility,
        "high_low_range_ratio": (highs - lows) / safe_closes,
        "relative_volume": relative_volume,
        "sma_5": sma5,
        "sma_15": sma15,
        "ema_9": ema9,
        "ema_21": ema21,
        "macd_signal_line": macd_signal,
        "macd_histogram_raw": macd_histogram,
        "vwap": vwap,
        "open": open_prices,
        "high": highs,
        "low": lows,
        "close": closes,
        "volume": volumes,
        "atr_14_raw": atr14,
    }

    for name in FEATURE_COLUMNS:
        features[name] = np.nan_to_num(
            features[name],
            nan=0.0,
            posinf=0.0,
            neginf=0.0,
        )

    return rows, features


def feature_matrix(features: Dict[str, np.ndarray]) -> np.ndarray:
    if not len(features["close"]):
        return np.empty((0, len(FEATURE_COLUMNS)), dtype=float)
    return np.column_stack([features[name] for name in FEATURE_COLUMNS]).astype(float)


def feature_summary(features: Dict[str, np.ndarray]) -> Dict[str, float]:
    if not len(features["close"]):
        return {}
    summary = {name: float(features[name][-1]) for name in FEATURE_COLUMNS}
    summary["atr_14"] = float(features["atr_14_raw"][-1])
    summary["vwap"] = float(features["vwap"][-1])
    return {name: round(value, 8) for name, value in summary.items()}
