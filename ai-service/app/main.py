import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.schemas import SignalRequest, SignalResponse, BacktestRequest, PortfolioAnalyzeRequest
from app.indicators import generate_signal, backtest, analyze_portfolio
from app.models import get_model_status

app = FastAPI(title="Quantora AI Signal Microservice", version="0.1.0")

origins_raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:4000")
allowed_origins = list(dict.fromkeys([
    "http://localhost:5173",
    *[origin.strip() for origin in origins_raw.split(",") if origin.strip()],
]))

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"status": "ok", "service": "quantora-ai-signal"}


@app.get("/api/v1/models/status")
def model_status():
    return get_model_status()


@app.post("/api/v1/signals/evaluate", response_model=SignalResponse)
def evaluate_signal(payload: SignalRequest):
    result = generate_signal(
        symbol=payload.symbol,
        market=payload.market,
        prices=payload.prices,
        candles=[candle.model_dump() for candle in payload.candles],
    )
    if payload.availableCash and payload.riskPercent:
        price = result["lastPrice"]
        atr = result["atr"] or price * 0.01
        risk_budget = payload.availableCash * payload.riskPercent / 100
        result["recommendedQty"] = max(0, int(risk_budget / max(atr, 0.01)))
    return result

@app.post("/api/v1/backtest")
def run_backtest(payload: BacktestRequest):
    return backtest(payload.model_dump())

@app.post("/api/v1/portfolio/analyze")
def run_portfolio_analysis(payload: PortfolioAnalyzeRequest):
    return analyze_portfolio(payload.model_dump())