from datetime import date
from typing import Literal

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from domain.strategy import StrategySpec
from services.auth import get_current_user
from services.llm import parse_strategy
from services.backtests import BacktestSettings, ensure_insights, run_full_backtest
from services.db import get_db
from services.patterns import pattern_report
from services.search import get_job, latest_job, run_holdout, start_search
from services.live import live_view
from services.replay import replay_view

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
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", settings.strategy_id).execute().data
    if not rows:  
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
    db = get_db(user["access_token"])
    query = db.table("backtest_runs").select("id, strategy_id, settings, summary, created_at")
    if strategy_id:
        query = query.eq("strategy_id", strategy_id)
    return query.order("created_at", desc=True).execute().data


@app.get("/backtests/{run_id}")
def get_backtest(run_id: str, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    rows = db.table("backtest_runs").select("*").eq("id", run_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Backtest nicht gefunden")
    run = rows[0]
    run["result"] = ensure_insights(run.get("result"))
    return run


@app.get("/live/{strategy_id}")
def live(strategy_id: str, symbol: str | None = None, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", strategy_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")
    try:
        return live_view(StrategySpec.model_validate(rows[0]["spec"]), symbol)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/replay/{strategy_id}")
def replay(strategy_id: str, day: date, symbol: str | None = None, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", strategy_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")
    try:
        return replay_view(StrategySpec.model_validate(rows[0]["spec"]), day, symbol)
    except LookupError as e: 
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.delete("/strategies/{strategy_id}")
def delete_strategy(strategy_id: str, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    result = db.table("strategies").delete().eq("id", strategy_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")
    return {"deleted": strategy_id}


@app.get("/patterns/{strategy_id}")
def patterns(strategy_id: str, session: str | None = None, user: dict = Depends(get_current_user)):
    """Muster-Explorer: Unter welchen Bedingungen laufen die Trades einer Sitzung besser oder schlechter?"""
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", strategy_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")
    try:
        return pattern_report(StrategySpec.model_validate(rows[0]["spec"]), session)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))


class SearchRequest(BaseModel):
    symbols: list[Literal["GBPUSD", "USDJPY"]] = Field(default=["GBPUSD", "USDJPY"], min_length=1)
    cost_pips: float = Field(default=1.0, ge=0, le=10)


@app.post("/search")
def search_start(body: SearchRequest, user: dict = Depends(get_current_user)):
    """Strategie-Suche im Hintergrund starten (läuft schon eine → diese zurückgeben)."""
    return start_search(user["sub"], sorted(set(body.symbols)), body.cost_pips).public()


@app.get("/search/latest")
def search_latest(user: dict = Depends(get_current_user)):
    job = latest_job(user["sub"])
    return job.public() if job else None


@app.get("/search/{job_id}")
def search_status(job_id: str, user: dict = Depends(get_current_user)):
    try:
        return get_job(job_id, user["sub"]).public()
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.post("/search/{job_id}/holdout/{candidate_id}")
def search_holdout(job_id: str, candidate_id: str, user: dict = Depends(get_current_user)):
    """Endtest eines Kandidaten auf den gesperrten Jahren – einmal, Ergebnis wird gemerkt."""
    try:
        return run_holdout(get_job(job_id, user["sub"]), candidate_id)
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e))
