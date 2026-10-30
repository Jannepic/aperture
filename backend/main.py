from datetime import date

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from domain.instruments import INSTRUMENTS, Symbol
from domain.strategy import StrategySpec
from services.market_data import available_years
from services.auth import get_current_user
from services.llm import parse_strategy
from services.backtests import BacktestSettings, ensure_insights, run_full_backtest
from services.db import get_db
from services.patterns import pattern_report
from services.search import get_job, latest_job, run_holdout, start_search
from services.evolve import get_evolve_job, latest_evolve_job, start_evolve
from services import system as system_service
from services.signal_import import detect_mapping, parse_trades, read_table
from domain.signal_check import check_provider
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
def live(strategy_id: str, symbol: str | None = None, account: float = 100_000, risk_pct: float = 0.5, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").eq("id", strategy_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Strategie nicht gefunden")
    try:
        return live_view(StrategySpec.model_validate(rows[0]["spec"]), symbol, account=account, risk_pct=risk_pct)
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
    symbols: list[Symbol] = Field(default=["GBPUSD", "USDJPY"], min_length=1)
    cost_factor: float = Field(default=1.0, ge=0, le=5)  # 1 = Standardkosten je Markt


@app.get("/instruments")
def instruments():
    """Alle hinterlegten Märkte + ob bzw. für welche Jahre HistData-Dateien vorliegen."""
    out = []
    for inst in INSTRUMENTS.values():
        years = available_years(inst.symbol)
        out.append({
            "symbol": inst.symbol, "label": inst.label, "kind": inst.kind, "pip": inst.pip, "unit": inst.unit,
            "digits": inst.digits, "cost_pips": inst.cost_pips, "cost_bp": inst.cost_bp,
            "available": bool(years), "years": [years[0], years[-1]] if years else None,
        })
    return out


@app.post("/search")
def search_start(body: SearchRequest, user: dict = Depends(get_current_user)):
    """Strategie-Suche im Hintergrund starten (läuft schon eine → diese zurückgeben)."""
    missing = [s for s in body.symbols if not available_years(s)]
    if missing:
        raise HTTPException(status_code=400, detail=f"Keine Kursdaten für {', '.join(missing)} (backend/data/HistData)")
    return start_search(user["sub"], sorted(set(body.symbols)), body.cost_factor).public()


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


class EvolveRequest(BaseModel):
    symbols: list[Symbol] = Field(default=["GBPUSD", "USDJPY"], min_length=1)
    cost_factor: float = Field(default=1.0, ge=0, le=5)
    generations: int = Field(default=40, ge=5, le=200)
    pop_size: int = Field(default=200, ge=50, le=1000)


@app.post("/evolve")
def evolve_start(body: EvolveRequest, user: dict = Depends(get_current_user)):
    missing = [s for s in body.symbols if not available_years(s)]
    if missing:
        raise HTTPException(status_code=400, detail=f"Keine Kursdaten für {', '.join(missing)}")
    return start_evolve(user["sub"], sorted(set(body.symbols)), body.cost_factor,
                        body.generations, body.pop_size).public()


@app.get("/evolve/latest")
def evolve_latest(user: dict = Depends(get_current_user)):
    job = latest_evolve_job(user["sub"])
    return job.public() if job else None


@app.get("/evolve/{job_id}")
def evolve_status(job_id: str, user: dict = Depends(get_current_user)):
    try:
        return get_evolve_job(job_id, user["sub"]).public()
    except LookupError as e:
        raise HTTPException(status_code=404, detail=str(e))


## ── System: aktive Strategie ──────────────────────────────


class ActivateRequest(BaseModel):
    strategy_id: str
    account_size: float = Field(default=100_000, gt=0)


@app.get("/system/status")
def system_status(user: dict = Depends(get_current_user)):
    return system_service.get_active(user["access_token"])


@app.post("/system/activate")
def system_activate(body: ActivateRequest, user: dict = Depends(get_current_user)):
    try:
        return system_service.activate(user["access_token"], body.strategy_id, body.account_size)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/system/reset")
def system_reset(user: dict = Depends(get_current_user)):
    result = system_service.reset(user["access_token"])
    if result is None:
        raise HTTPException(status_code=404, detail="Keine aktive Strategie vorhanden")
    return result


@app.get("/system/archive")
def system_archive(user: dict = Depends(get_current_user)):
    return system_service.get_archive(user["access_token"])


class SignalCheckRequest(BaseModel):
    csv_text: str = Field(min_length=10, max_length=10_000_000)  # Inhalt der CSV-Datei (liest das Frontend ein)
    start_balance: float | None = Field(default=None, gt=0)
    mapping: dict[str, str | None] | None = None  # eigene Spalten-Zuordnung, falls die Erkennung danebenliegt


@app.post("/signal-check")
def signal_check(body: SignalCheckRequest, user: dict = Depends(get_current_user)):
    """Copy-Trading-Anbieter prüfen: CSV-Export → Kennzahlen, Warnsignale, Ampel-Urteil. Nichts wird gespeichert."""
    try:
        trades, mapping, columns, skipped = parse_trades(body.csv_text, body.mapping)
        report = check_provider(trades, body.start_balance)
    except ValueError as e:
        try:
            columns = list(read_table(body.csv_text).columns)
        except Exception:  # noqa: BLE001 – Datei gar nicht lesbar
            columns = []
        raise HTTPException(status_code=422, detail={
            "message": str(e), "columns": columns, "mapping": detect_mapping(columns) | (body.mapping or {}),
        })
    return {"report": report, "mapping": mapping, "columns": columns, "skipped": skipped}
