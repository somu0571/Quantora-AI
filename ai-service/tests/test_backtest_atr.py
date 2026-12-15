import unittest

from pydantic import ValidationError

from app.indicators import backtest
from app.main import run_backtest
from app.schemas import BacktestRequest


class BacktestAtrTests(unittest.TestCase):
    def setUp(self):
        self.prices = [100 - index for index in range(40)] + [
            65, 67, 69, 71, 73, 75, 77, 79, 81, 83, 85, 87, 89, 91, 93, 95, 68
        ]
        self.payload = {
            "symbol": "TEST",
            "prices": self.prices,
            "rsiBuyThreshold": 80,
            "rsiSellThreshold": 100,
        }

    def test_omitted_atr_multiplier_preserves_default_backtest(self):
        default_result = backtest(self.payload)
        explicit_default_result = backtest({**self.payload, "atrMultiplier": None})
        request = BacktestRequest.model_validate(self.payload)

        self.assertEqual(default_result, explicit_default_result)
        self.assertEqual(default_result, run_backtest(request))
        self.assertNotIn("atrMultiplier", default_result)
        self.assertEqual(default_result["trades"][-1]["type"], "BUY")

    def test_positive_atr_multiplier_adds_stop_exit_and_echoes_parameter(self):
        request = BacktestRequest.model_validate({**self.payload, "atrMultiplier": 1.0})
        result = run_backtest(request)
        stop_exit = next(trade for trade in result["trades"] if trade.get("exitReason") == "ATR_STOP")

        self.assertEqual(result["atrMultiplier"], 1.0)
        self.assertLess(stop_exit["price"], stop_exit["atrStopPrice"])
        self.assertEqual(result["trades"][0]["type"], "BUY")
        self.assertIn("atrStopPrice", result["trades"][0])

    def test_atr_multiplier_must_be_finite_and_positive(self):
        for value in (0, -1, float("inf"), float("nan")):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    BacktestRequest.model_validate({**self.payload, "atrMultiplier": value})


if __name__ == "__main__":
    unittest.main()
