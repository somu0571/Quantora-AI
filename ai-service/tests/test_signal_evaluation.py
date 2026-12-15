import unittest
import numpy as np

from app.indicators import generate_signal
from app.features import FEATURE_COLUMNS, build_feature_frame
from app.main import evaluate_signal, model_status
from app.models import XGBClassifier, LGBMClassifier, IsolationForest, RandomForestClassifier
from app.schemas import SignalRequest, SignalResponse


ML_STACK_AVAILABLE = all((
    XGBClassifier is not None,
    LGBMClassifier is not None,
    IsolationForest is not None,
    RandomForestClassifier is not None,
))


class SignalEvaluationTests(unittest.TestCase):
    def test_signal_keeps_existing_fields_and_adds_indicator_context(self):
        prices = [100 + index * 2 for index in range(80)]
        result = generate_signal("test", "IN", prices)
        response = SignalResponse.model_validate(result)
        indicators = response.indicators

        self.assertEqual(response.symbol, "TEST")
        self.assertEqual(response.regime, "TRENDING")
        self.assertEqual(indicators["sampleCount"], len(prices))
        self.assertIsNotNone(indicators["ema9"])
        self.assertIsNotNone(indicators["ema21"])
        self.assertIsNotNone(indicators["macdLine"])
        self.assertIsNotNone(indicators["macdSignal"])
        self.assertIsNotNone(indicators["macdHistogram"])
        self.assertEqual(indicators["vwapProxy"], round(sum(prices) / len(prices), 4))
        self.assertEqual(indicators["priorWindowHigh"], max(prices[-21:-1]))
        self.assertEqual(indicators["priorWindowLow"], min(prices[-21:-1]))
        self.assertTrue(response.reasons)
        self.assertEqual(
            set(response.models),
            {
                "xgboost",
                "lightgbm",
                "lstm",
                "random_forest_regime",
                "isolation_forest_anomaly",
            },
        )
        self.assertIn("return_15", response.featureSummary)
        self.assertIn(response.models["xgboost"]["signal"], {"BUY", "HOLD", "SELL"})
        self.assertIsInstance(response.models["isolation_forest_anomaly"]["is_anomaly"], bool)
        self.assertEqual(
            response.models["isolation_forest_anomaly"]["flagged"],
            response.models["isolation_forest_anomaly"]["is_anomaly"],
        )

    def test_feature_builder_uses_ohlcv_and_returns_finite_features(self):
        prices = [100 + index * 0.5 for index in range(40)]
        candles = [
            {
                "open": price - 0.2,
                "high": price + 0.4,
                "low": price - 0.5,
                "close": price,
                "volume": 1000 + index * 20,
            }
            for index, price in enumerate(prices)
        ]
        _, features = build_feature_frame(prices, candles)
        result = generate_signal("test", "IN", prices, candles)

        self.assertTrue(all(np.isfinite(features[name]).all() for name in FEATURE_COLUMNS))
        self.assertGreater(features["relative_volume"][-1], 0)
        self.assertEqual(
            result["indicators"]["vwapProxyMethod"],
            "volume-weighted typical price",
        )
        self.assertEqual(result["indicators"]["sampleCount"], len(candles))

    def test_model_status_exposes_all_requested_modules(self):
        status = model_status()

        self.assertEqual(
            set(status["models"]),
            {
                "xgboost",
                "lightgbm",
                "lstm",
                "random_forest_regime",
                "isolation_forest_anomaly",
            },
        )
        self.assertEqual(status["feature_count"], len(FEATURE_COLUMNS))
        self.assertGreater(status["sequence_window"], 0)

    def test_signal_request_accepts_ohlcv_without_changing_legacy_prices(self):
        prices = [100 + index for index in range(24)]
        candles = [
            {"open": price - 0.1, "high": price + 0.5, "low": price - 0.5, "close": price, "volume": 500}
            for price in prices
        ]
        payload = SignalRequest(symbol="test", market="IN", prices=prices, candles=candles)
        response = SignalResponse.model_validate(evaluate_signal(payload))

        self.assertEqual(response.indicators["sampleCount"], len(prices))
        self.assertIn("isolation_forest_anomaly", response.models)

    @unittest.skipUnless(ML_STACK_AVAILABLE, "optional tree-model dependencies are not installed")
    def test_rolling_models_fit_and_isolation_forest_flags_a_volume_price_spike(self):
        prices = [100 + index * 0.02 + 0.5 * np.sin(index / 5) for index in range(119)]
        prices.append(prices[-1] * 1.08)
        candles = [
            {"open": price, "high": price * 1.001, "low": price * 0.999, "close": price, "volume": 1000}
            for price in prices
        ]
        candles[-1]["high"] = prices[-1] * 1.02
        candles[-1]["volume"] = 100000

        result = generate_signal("test", "US", prices, candles)

        for model_name in ("xgboost", "lightgbm", "random_forest_regime", "isolation_forest_anomaly"):
            self.assertTrue(result["models"][model_name]["available"], model_name)
        self.assertTrue(result["models"]["xgboost"]["feature_importance"])
        self.assertTrue(result["models"]["lightgbm"]["feature_importance"])
        self.assertTrue(result["models"]["random_forest_regime"]["feature_importance"])
        self.assertTrue(result["models"]["isolation_forest_anomaly"]["is_anomaly"])
        self.assertEqual(result["models"]["lstm"]["mode"], "sequence_fallback")

    def test_insufficient_history_returns_null_long_window_indicators(self):
        result = generate_signal("test", "US", [100, 102])
        response = SignalResponse.model_validate(result)

        self.assertEqual(response.regime, "RANGE_BOUND")
        self.assertIsNone(response.indicators["ema9"])
        self.assertIsNone(response.indicators["ema21"])
        self.assertIsNone(response.indicators["macdLine"])
        self.assertIsNone(response.indicators["macdSignal"])
        self.assertIsNone(response.indicators["rsiDispersion"])
        self.assertEqual(response.indicators["priorWindowSize"], 1)

    def test_high_volatility_chop_is_classified_and_confidence_is_reduced(self):
        prices = [90, 100, 110, 100] * 20
        response = SignalResponse.model_validate(generate_signal("test", "IN", prices))

        self.assertEqual(response.regime, "HIGH_VOL_CHOP")
        self.assertLessEqual(response.confidence, 0.76)
        self.assertIn(
            "high_vol_chop_confidence_haircut",
            [reason.code for reason in response.reasons],
        )


if __name__ == "__main__":
    unittest.main()
