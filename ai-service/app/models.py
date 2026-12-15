import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from app.features import FEATURE_COLUMNS, feature_matrix

try:
    from xgboost import XGBClassifier
except ImportError:
    XGBClassifier = None

try:
    from lightgbm import LGBMClassifier
except ImportError:
    LGBMClassifier = None

try:
    from sklearn.ensemble import IsolationForest, RandomForestClassifier
except ImportError:
    IsolationForest = None
    RandomForestClassifier = None

try:
    import torch
    from torch import nn
except ImportError:
    torch = None
    nn = None


_SIGNAL_NAMES = {-1: "SELL", 0: "HOLD", 1: "BUY"}
_LSTM_MODEL = None
_LSTM_MODEL_KEY = None


def _probabilities_for_signal(signal: str, confidence: float) -> Dict[str, float]:
    confidence = float(np.clip(confidence, 0.0, 1.0))
    if signal == "BUY":
        return {"BUY": confidence, "HOLD": (1 - confidence) * 0.6, "SELL": (1 - confidence) * 0.4}
    if signal == "SELL":
        return {"BUY": (1 - confidence) * 0.4, "HOLD": (1 - confidence) * 0.6, "SELL": confidence}
    return {"BUY": (1 - confidence) * 0.5, "HOLD": confidence, "SELL": (1 - confidence) * 0.5}


def _fallback_signal(signal: str, confidence: float, reason: str) -> Dict[str, Any]:
    return {
        "signal": signal,
        "bias": signal,
        "confidence": round(float(confidence), 4),
        "directional_confidence": round(float(confidence), 4),
        "probabilities": _probabilities_for_signal(signal, confidence),
        "available": False,
        "mode": "indicator_fallback",
        "reason": reason,
    }


def _feature_importance(model: Any) -> List[Dict[str, Any]]:
    values = getattr(model, "feature_importances_", None)
    if values is None or len(values) != len(FEATURE_COLUMNS):
        return []
    total = float(np.sum(values))
    if not np.isfinite(total) or total <= 0:
        return []
    ranked = sorted(
        zip(FEATURE_COLUMNS, values),
        key=lambda item: float(item[1]),
        reverse=True,
    )
    return [
        {"feature": name, "weight": round(float(value) / total, 6)}
        for name, value in ranked[:5]
        if float(value) > 0
    ]


def _training_data(matrix: np.ndarray, closes: np.ndarray, features: Dict[str, np.ndarray]) -> Tuple[np.ndarray, np.ndarray]:
    horizon = 3
    first_sample = 20
    final_sample = len(closes) - horizon
    if final_sample <= first_sample:
        return np.empty((0, matrix.shape[1])), np.empty((0,), dtype=int)

    sample_indexes = np.arange(first_sample, final_sample)
    future_return = closes[sample_indexes + horizon] / np.maximum(np.abs(closes[sample_indexes]), 1e-12) - 1
    threshold = np.maximum(0.001, features["atr_14_pct"][sample_indexes] * 0.25)
    labels = np.where(future_return > threshold, 1, np.where(future_return < -threshold, -1, 0))
    return matrix[sample_indexes], labels.astype(int)


def _fit_directional_model(
    model_class: Any,
    model_name: str,
    matrix: np.ndarray,
    closes: np.ndarray,
    features: Dict[str, np.ndarray],
    fallback_signal: str,
    fallback_confidence: float,
) -> Dict[str, Any]:
    if model_class is None:
        return _fallback_signal(fallback_signal, fallback_confidence, "optional_dependency_unavailable")

    x_train, labels = _training_data(matrix, closes, features)
    classes = np.unique(labels)
    if len(labels) < 30 or len(classes) < 2:
        return _fallback_signal(fallback_signal, fallback_confidence, "insufficient_labeled_history")

    class_indexes = {label: index for index, label in enumerate(classes)}
    y_train = np.asarray([class_indexes[label] for label in labels], dtype=int)
    try:
        if model_name == "xgboost":
            model = model_class(
                objective="multi:softprob",
                num_class=len(classes),
                n_estimators=24,
                max_depth=3,
                learning_rate=0.08,
                subsample=0.9,
                colsample_bytree=0.9,
                tree_method="hist",
                n_jobs=1,
                random_state=17,
                verbosity=0,
            )
        else:
            model = model_class(
                objective="multiclass",
                n_estimators=24,
                max_depth=3,
                learning_rate=0.08,
                min_child_samples=5,
                n_jobs=1,
                random_state=17,
                verbosity=-1,
            )
        model.fit(x_train, y_train)
        raw_probabilities = model.predict_proba(matrix[-1:].reshape(1, -1))[0]
        probabilities = {name: 0.0 for name in ("BUY", "HOLD", "SELL")}
        for label, class_index in class_indexes.items():
            probabilities[_SIGNAL_NAMES[int(label)]] = float(raw_probabilities[class_index])
        predicted_signal = max(probabilities, key=probabilities.get)
        return {
            "signal": predicted_signal,
            "bias": predicted_signal,
            "confidence": round(probabilities[predicted_signal], 4),
            "directional_confidence": round(probabilities[predicted_signal], 4),
            "probabilities": {name: round(value, 6) for name, value in probabilities.items()},
            "feature_importance": _feature_importance(model),
            "available": True,
            "mode": "rolling_history_fit",
            "reason": None,
        }
    except Exception as error:
        return _fallback_signal(
            fallback_signal,
            fallback_confidence,
            f"fit_failed:{type(error).__name__}",
        )


def _regime_labels(matrix: np.ndarray, features: Dict[str, np.ndarray]) -> np.ndarray:
    atr_percent = features["atr_14_pct"]
    trend_spread = np.abs(features["ema_9_distance"] - features["ema_21_distance"])
    high_volatility_chop = (atr_percent >= 0.02) & (trend_spread < 0.0075)
    labels = np.full(len(matrix), "RANGE_BOUND", dtype=object)
    labels[trend_spread >= 0.005] = "TRENDING"
    labels[high_volatility_chop] = "HIGH_VOL_CHOP"
    return labels


def _random_forest_regime(
    matrix: np.ndarray,
    features: Dict[str, np.ndarray],
    fallback_regime: str,
) -> Dict[str, Any]:
    if RandomForestClassifier is None:
        return {
            "regime": fallback_regime,
            "confidence": 0.5,
            "available": False,
            "mode": "indicator_fallback",
            "reason": "optional_dependency_unavailable",
        }
    if len(matrix) < 40:
        return {
            "regime": fallback_regime,
            "confidence": 0.5,
            "available": False,
            "mode": "indicator_fallback",
            "reason": "insufficient_history",
        }

    labels = _regime_labels(matrix, features)
    first_sample = 20
    if len(np.unique(labels[first_sample:])) < 2:
        return {
            "regime": fallback_regime,
            "confidence": 0.5,
            "available": False,
            "mode": "indicator_fallback",
            "reason": "insufficient_regime_variation",
        }
    try:
        model = RandomForestClassifier(
            n_estimators=40,
            max_depth=4,
            min_samples_leaf=2,
            n_jobs=1,
            class_weight="balanced",
            random_state=23,
        )
        model.fit(matrix[first_sample:], labels[first_sample:])
        probabilities = model.predict_proba(matrix[-1:].reshape(1, -1))[0]
        index = int(np.argmax(probabilities))
        return {
            "regime": str(model.classes_[index]),
            "confidence": round(float(probabilities[index]), 4),
            "feature_importance": _feature_importance(model),
            "available": True,
            "mode": "rolling_history_fit",
            "reason": None,
        }
    except Exception as error:
        return {
            "regime": fallback_regime,
            "confidence": 0.5,
            "available": False,
            "mode": "indicator_fallback",
            "reason": f"fit_failed:{type(error).__name__}",
        }


def _fallback_anomaly(features: Dict[str, np.ndarray]) -> Tuple[bool, float]:
    if len(features["close"]) < 5:
        return False, 0.0
    recent_start = max(0, len(features["close"]) - 40)
    anomaly_inputs = (
        features["return_1"][recent_start:],
        features["atr_14_pct"][recent_start:],
        features["high_low_range_ratio"][recent_start:],
    )
    maximum_robust_z = 0.0
    for values in anomaly_inputs:
        values = values[np.isfinite(values)]
        if len(values) < 4:
            continue
        median = float(np.median(values[:-1]))
        mad = float(np.median(np.abs(values[:-1] - median)))
        scale = max(1.4826 * mad, float(np.std(values[:-1]) * 0.25), 1e-8)
        maximum_robust_z = max(maximum_robust_z, abs(float(values[-1]) - median) / scale)
    volume = features["relative_volume"][-1]
    volume_score = max(0.0, float(volume) - 1.0) / 2.0
    score = float(np.clip(max(maximum_robust_z / 8.0, volume_score / 4.0), 0.0, 1.0))
    return bool(maximum_robust_z >= 4.5 or volume >= 4.0), round(score, 4)


def _isolation_forest(features: Dict[str, np.ndarray]) -> Dict[str, Any]:
    fallback_anomaly, fallback_score = _fallback_anomaly(features)
    if IsolationForest is None:
        return {
            "is_anomaly": fallback_anomaly,
            "flagged": fallback_anomaly,
            "anomaly_score": fallback_score,
            "available": False,
            "mode": "robust_statistical_fallback",
            "reason": "optional_dependency_unavailable",
        }
    matrix = np.column_stack([
        features["return_1"],
        features["atr_14_pct"],
        features["high_low_range_ratio"],
        np.log1p(np.maximum(features["relative_volume"], 0)),
    ])
    if len(matrix) < 30:
        return {
            "is_anomaly": fallback_anomaly,
            "flagged": fallback_anomaly,
            "anomaly_score": fallback_score,
            "available": False,
            "mode": "robust_statistical_fallback",
            "reason": "insufficient_history",
        }
    try:
        model = IsolationForest(
            n_estimators=50,
            contamination=0.05,
            max_samples=min(256, len(matrix)),
            random_state=29,
            n_jobs=1,
        )
        model.fit(matrix)
        is_anomaly = bool(model.predict(matrix[-1:])[0] == -1)
        score_samples = model.score_samples(matrix)
        decision = float(model.decision_function(matrix[-1:])[0])
        scale = max(float(np.std(score_samples)), 1e-8)
        anomaly_score = float(np.clip(0.5 - decision / (4.0 * scale), 0.0, 1.0))
        return {
            "is_anomaly": is_anomaly,
            "flagged": is_anomaly,
            "anomaly_score": round(anomaly_score, 4),
            "available": True,
            "mode": "rolling_history_fit",
            "reason": None,
        }
    except Exception as error:
        return {
            "is_anomaly": fallback_anomaly,
            "flagged": fallback_anomaly,
            "anomaly_score": fallback_score,
            "available": False,
            "mode": "robust_statistical_fallback",
            "reason": f"fit_failed:{type(error).__name__}",
        }


def _load_lstm_model() -> Tuple[Any, Optional[str]]:
    global _LSTM_MODEL, _LSTM_MODEL_KEY
    path_value = os.getenv("QUANTORA_LSTM_WEIGHTS", "").strip()
    if not path_value:
        return None, "weights_not_configured"
    if torch is None or nn is None:
        return None, "torch_unavailable"

    path = Path(path_value)
    if not path.is_file():
        return None, "weights_file_not_found"
    key = f"{path.resolve()}:{path.stat().st_mtime_ns}"
    if _LSTM_MODEL_KEY == key and _LSTM_MODEL is not None:
        return _LSTM_MODEL, None

    class SequenceClassifier(nn.Module):
        def __init__(self, input_size: int, hidden_size: int):
            super().__init__()
            self.lstm = nn.LSTM(input_size, hidden_size, batch_first=True)
            self.head = nn.Linear(hidden_size, 3)

        def forward(self, sequence):
            output, _ = self.lstm(sequence)
            return self.head(output[:, -1, :])

    try:
        checkpoint = torch.load(path, map_location="cpu", weights_only=True)
        if not isinstance(checkpoint, dict):
            return None, "invalid_checkpoint_format"
        input_size = int(checkpoint.get("input_size", len(FEATURE_COLUMNS)))
        hidden_size = int(checkpoint.get("hidden_size", 32))
        if input_size != len(FEATURE_COLUMNS):
            return None, "checkpoint_feature_count_mismatch"
        model = SequenceClassifier(input_size, hidden_size)
        model.load_state_dict(checkpoint.get("state_dict", checkpoint))
        model.eval()
        _LSTM_MODEL = model
        _LSTM_MODEL_KEY = key
        return model, None
    except Exception as error:
        return None, f"weights_load_failed:{type(error).__name__}"


def _lstm_prediction(matrix: np.ndarray, fallback_signal: str) -> Dict[str, Any]:
    sequence_length = 30
    if len(matrix) < sequence_length:
        return _fallback_signal(
            fallback_signal,
            0.5,
            "sequence_too_short",
        )
    model, load_error = _load_lstm_model()
    if model is None or torch is None:
        tail = matrix[-min(8, len(matrix)):, 0]
        score = float(np.clip(np.sum(tail), -0.02, 0.02) / 0.02)
        signal = "BUY" if score > 0.12 else "SELL" if score < -0.12 else "HOLD"
        confidence = float(np.clip(0.5 + abs(score) * 0.25, 0.5, 0.9))
        return {
            **_fallback_signal(signal, confidence, load_error or "weights_unavailable"),
            "mode": "sequence_fallback",
        }

    sequence = matrix[-sequence_length:].copy()
    mean = sequence.mean(axis=0, keepdims=True)
    scale = sequence.std(axis=0, keepdims=True)
    sequence = (sequence - mean) / np.maximum(scale, 1e-6)
    try:
        with torch.no_grad():
            logits = model(torch.tensor(sequence, dtype=torch.float32).unsqueeze(0))
            predicted = torch.softmax(logits, dim=-1)[0].cpu().numpy()
        labels = (-1, 0, 1)
        probabilities = {name: 0.0 for name in ("BUY", "HOLD", "SELL")}
        for index, label in enumerate(labels):
            probabilities[_SIGNAL_NAMES[label]] = float(predicted[index])
        signal = max(probabilities, key=probabilities.get)
        return {
            "signal": signal,
            "bias": signal,
            "confidence": round(probabilities[signal], 4),
            "directional_confidence": round(probabilities[signal], 4),
            "probabilities": {name: round(value, 6) for name, value in probabilities.items()},
            "available": True,
            "mode": "pretrained_weights",
            "reason": None,
        }
    except Exception as error:
        return {
            **_fallback_signal(fallback_signal, 0.5, f"inference_failed:{type(error).__name__}"),
            "mode": "sequence_fallback",
        }


def _model_status() -> Dict[str, Any]:
    weights_path = os.getenv("QUANTORA_LSTM_WEIGHTS", "").strip()
    lstm_model, lstm_error = _load_lstm_model()
    return {
        "feature_count": len(FEATURE_COLUMNS),
        "feature_columns": list(FEATURE_COLUMNS),
        "sequence_window": 30,
        "models": {
            "xgboost": {
                "installed": XGBClassifier is not None,
                "status": "rolling-fit" if XGBClassifier is not None else "fallback",
                "weights": "fit per evaluation from supplied bars",
            },
            "lightgbm": {
                "installed": LGBMClassifier is not None,
                "status": "rolling-fit" if LGBMClassifier is not None else "fallback",
                "weights": "fit per evaluation from supplied bars",
            },
            "lstm": {
                "installed": torch is not None,
                "status": "pretrained" if lstm_model is not None else "sequence-fallback",
                "weights_configured": bool(weights_path),
                "weights_available": lstm_model is not None,
                "reason": lstm_error,
            },
            "random_forest_regime": {
                "installed": RandomForestClassifier is not None,
                "status": "rolling-fit" if RandomForestClassifier is not None else "fallback",
                "weights": "fit per evaluation from supplied bars",
            },
            "isolation_forest_anomaly": {
                "installed": IsolationForest is not None,
                "status": "rolling-fit" if IsolationForest is not None else "statistical-fallback",
                "weights": "fit per evaluation from supplied bars",
            },
        },
    }


def get_model_status() -> Dict[str, Any]:
    return _model_status()


def run_model_ensemble(
    features: Dict[str, np.ndarray],
    closes: np.ndarray,
    fallback_signal: str,
    fallback_confidence: float,
    fallback_regime: str,
) -> Tuple[Dict[str, Any], str, float, str]:
    matrix = feature_matrix(features)
    xgboost = _fit_directional_model(
        XGBClassifier, "xgboost", matrix, closes, features, fallback_signal, fallback_confidence
    )
    lightgbm = _fit_directional_model(
        LGBMClassifier, "lightgbm", matrix, closes, features, fallback_signal, fallback_confidence
    )
    lstm = _lstm_prediction(matrix, fallback_signal)
    random_forest_regime = _random_forest_regime(matrix, features, fallback_regime)
    isolation_forest_anomaly = _isolation_forest(features)
    models = {
        "xgboost": xgboost,
        "lightgbm": lightgbm,
        "lstm": lstm,
        "random_forest_regime": random_forest_regime,
        "isolation_forest_anomaly": isolation_forest_anomaly,
    }

    components = [(fallback_signal, fallback_confidence, 0.4)]
    components.extend(
        (model["signal"], model["confidence"], weight)
        for model, weight in ((xgboost, 0.25), (lightgbm, 0.25), (lstm, 0.1))
        if model["available"]
    )
    if not any(model["available"] for model in (xgboost, lightgbm, lstm)):
        ensemble_signal = fallback_signal
        ensemble_confidence = fallback_confidence
    else:
        total_weight = sum(weight for _, _, weight in components)
        blended = {name: 0.0 for name in ("BUY", "HOLD", "SELL")}
        for signal, confidence, weight in components:
            probabilities = _probabilities_for_signal(signal, confidence)
            for name in blended:
                blended[name] += probabilities[name] * weight / total_weight
        ensemble_signal = max(blended, key=blended.get)
        ensemble_confidence = float(np.clip(blended[ensemble_signal], 0.5, 0.95))

    regime_result = random_forest_regime
    selected_regime = (
        regime_result["regime"] if regime_result["available"] else fallback_regime
    )
    return models, ensemble_signal, round(ensemble_confidence, 2), selected_regime
