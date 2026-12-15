from typing import List, Literal, Dict, Any
from pydantic import BaseModel, Field


class SignalRequest(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=24)
    market: Literal["IN", "US"] = "IN"
    prices: List[float] = Field(..., min_length=2)


class SignalResponse(BaseModel):
    symbol: str
    market: str
    lastPrice: float
    signal: Literal["BUY", "SELL", "HOLD"]
    confidence: float
    indicators: Dict[str, Any]
    rationale: List[str]