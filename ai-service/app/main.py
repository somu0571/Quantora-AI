import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.schemas import SignalRequest, SignalResponse
from app.indicators import generate_signal

app = FastAPI(title="Quantora AI Signal Microservice", version="0.1.0")

origins_raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:5173,http://localhost:4000")
allowed_origins = [o.strip() for o in origins_raw.split(",") if o.strip()]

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


@app.post("/api/v1/signals/evaluate", response_model=SignalResponse)
def evaluate_signal(payload: SignalRequest):
    return generate_signal(
        symbol=payload.symbol,
        market=payload.market,
        prices=payload.prices,
    )