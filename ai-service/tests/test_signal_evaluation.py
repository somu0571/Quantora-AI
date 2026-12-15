import unittest

from app.indicators import generate_signal
from app.schemas import SignalResponse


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
