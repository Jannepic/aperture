from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from domain.strategy import StrategySpec
from services.auth import get_current_user
from services.llm import parse_strategy
from services.backtests import BacktestSettings, run_full_backtest
from services.db import get_db
from services.live import live_view

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class ParseRequest(BaseModel):
    document: str


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/me")
def me(user: dict = Depends(get_current_user)):
    return {"user_id": user["sub"], "email": user.get("email")}


@app.post("/strategies/parse")
def parse(body: ParseRequest, user: dict = Depends(get_current_user)) -> StrategySpec:
    return parse_strategy(body.document)


class SaveStrategyRequest(BaseModel):
    spec: StrategySpec
    source_text: str | None = None

@app.post("/strategies")
def save_strategy(body: SaveStrategyRequest, user: dict = 
                  Depends(get_current_user)):
    db = get_db(user["access_token"])
    result = db.table("strategies").insert({
        "name" : body.spec.name,
        "source_text" : body.source_text,
        "spec" : body.spec.model_dump(mode="json")
    }).execute()
    return result.data[0]


@app.get("/strategies")
def list_strategies(user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    return db.table("strategies").select("*").order("created_at", desc=True).execute().data


@app.post("/backtests")
def create_backtest(settings: BacktestSettings, user: dict = Depends(get_current_user)):
    """Gespeicherte Strategie laden, Backtest rechnen, Ergebnis speichern und zurückgeben."""
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", settings.strategy_id).execute().data
    if not rows:  # gibt es nicht – oder gehört (dank RLS) einem anderen User
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")

    spec = StrategySpec.model_validate(rows[0]["spec"])
    summary, result = run_full_backtest(spec, settings)

    saved = db.table("backtest_runs").insert({
        "strategy_id": settings.strategy_id,
        "settings": settings.model_dump(mode="json"),
        "summary": summary,
        "result": result,
    }).execute()
    return saved.data[0]


@app.get("/backtests")
def list_backtests(strategy_id: str | None = None, user: dict = Depends(get_current_user)):
    """Bisherige Läufe (ohne die großen Details), optional nur für eine Strategie."""
    db = get_db(user["access_token"])
    query = db.table("backtest_runs").select("id, strategy_id, settings, summary, created_at")
    if strategy_id:
        query = query.eq("strategy_id", strategy_id)
    return query.order("created_at", desc=True).execute().data


@app.get("/backtests/{run_id}")
def get_backtest(run_id: str, user: dict = Depends(get_current_user)):
    """Ein Lauf mit allen Details (Trades, Kurven, Challenge-Versuche)."""
    db = get_db(user["access_token"])
    rows = db.table("backtest_runs").select("*").eq("id", run_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Backtest nicht gefunden")
    return rows[0]


@app.get("/live/{strategy_id}")
def live(strategy_id: str, symbol: str | None = None, user: dict = Depends(get_current_user)):
    """Heutige Kerzen + Status der Strategie (Spanne, Trigger, Trade) – nur Anzeige, keine Orders."""
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", strategy_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")
    try:
        return live_view(StrategySpec.model_validate(rows[0]["spec"]), symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

