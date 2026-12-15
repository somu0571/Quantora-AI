from typing import List, Literal, Dict, Any, Optional
from pydantic import BaseModel, Field, FiniteFloat


class SignalRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=24)
    market: Literal["IN", "US"] = "IN"
    prices: List[float] = Field(..., min_length=2)
    availableCash: Optional[float] = 0
    riskPercent: Optional[float] = 1.0


class SignalReason(BaseModel):
    code: str
    category: str
    message: str
    value: Optional[float] = None


class SignalResponse(BaseModel):
    symbol: str
    market: str
    lastPrice: float
    signal: Literal["BUY", "SELL", "HOLD"]
    confidence: float
    indicators: Dict[str, Any]
    rationale: List[str]
    reasons: List[SignalReason]
    regime: Literal["TRENDING", "RANGE_BOUND", "HIGH_VOL_CHOP"]
    momentum: Optional[float] = None
    atr: Optional[float] = None
    volatilityRegime: Optional[str] = None
    suggestedStopLoss: Optional[float] = None
    suggestedTarget: Optional[float] = None
    recommendedQty: Optional[float] = None

class BacktestRequest(BaseModel):
    symbol: str
    market: Literal["IN", "US"] = "IN"
    prices: List[float] = Field(..., min_length=10)
    shortWindow: int = 5
    longWindow: int = 15
    rsiBuyThreshold: float = 35
    rsiSellThreshold: float = 65
    initialCapital: float = 100000
    atrMultiplier: Optional[FiniteFloat] = Field(default=None, gt=0)

class PortfolioPosition(BaseModel):
    symbol: str
    market: Optional[Literal["IN", "US"]] = None
    quantity: float = 0
    avgBuyPrice: float = 0
    currentPrice: Optional[float] = None
    sector: Optional[str] = None

class PortfolioAnalyzeRequest(BaseModel):
    positions: List[PortfolioPosition] = []
    cashBalance: float = 0
    currency: str = "USD"