import os
from datetime import date, datetime
from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from domain.instruments import INSTRUMENTS, Symbol
from domain.strategy import StrategySpec
from services.market_data import available_years
from services.auth import get_current_user
from services.llm import parse_strategy, parse_trade_screenshot, parse_chart_screenshot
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
BROKER = os.environ.get("BROKER", "ctrader")
if BROKER == "oanda":
    from services import oanda as broker_service
else:
    from services import ctrader as broker_service

CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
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


## ── Quote (Live-Preis für Prep-Rechner) ─────────────────


@app.get("/quote/{symbol}")
def quote(symbol: str, user: dict = Depends(get_current_user)):
    """Aktueller Kurs + Pip-Wert in EUR für den Prep-Rechner."""
    from domain.instruments import instrument as get_inst, INSTRUMENTS
    from domain.risk import pip_value_usd
    import yfinance as yf

    if symbol not in INSTRUMENTS:
        raise HTTPException(status_code=404, detail=f"Markt {symbol} nicht hinterlegt")

    inst = get_inst(symbol)
    try:
        price = float(yf.Ticker(inst.yahoo).fast_info.last_price)
    except Exception:
        raise HTTPException(status_code=502, detail=f"Kein Live-Kurs für {symbol}")

    pv_usd = pip_value_usd(symbol, price)

    try:
        eur_usd = float(yf.Ticker("EURUSD=X").fast_info.last_price)
    except Exception:
        eur_usd = 1.08

    return {
        "symbol": symbol,
        "price": round(price, inst.digits),
        "pip": inst.pip,
        "pip_value_usd": round(pv_usd, 4),
        "pip_value_eur": round(pv_usd / eur_usd, 4),
        "spread_pips": inst.cost_pips,
        "digits": inst.digits,
    }


## ── Prep: Chart-Screenshot parsen ────────────────────────


class ChartParseRequest(BaseModel):
    image: str
    symbol: str = ""


@app.post("/prep/parse-chart")
def prep_parse_chart(req: ChartParseRequest, user: dict = Depends(get_current_user)):
    """TradingView-Screenshot → Asia-Range + Bias."""
    return parse_chart_screenshot(req.image, req.symbol)


class ChartAnalysisRequest(BaseModel):
    image: str
    symbol: str
    bias: str = ""
    asia_high: float | None = None
    asia_low: float | None = None
    phase: str = ""
    phase_warning: str | None = None


@app.post("/prep/analyze-chart")
def prep_analyze_chart(req: ChartAnalysisRequest, user: dict = Depends(get_current_user)):
    """TradingView-Screenshot + Prep-Kontext → Analyse."""
    from services.llm import analyze_chart
    return analyze_chart(
        image_data_url=req.image,
        symbol=req.symbol,
        bias=req.bias,
        asia_high=req.asia_high,
        asia_low=req.asia_low,
        phase=req.phase,
        phase_warning=req.phase_warning,
    )


## ── Journal ──────────────────────────────────────────────


class ScreenshotParseRequest(BaseModel):
    image: str


@app.post("/journal/parse-screenshot")
def journal_parse_screenshot(body: ScreenshotParseRequest, user: dict = Depends(get_current_user)):
    try:
        return parse_trade_screenshot(body.image)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Screenshot konnte nicht gelesen werden: {e}")


class JournalEntry(BaseModel):
    traded_at: datetime
    symbol: str
    direction: str = Field(pattern=r"^(long|short)$")
    lots: float = Field(gt=0)
    entry_price: float
    stop_price: float | None = None
    target_price: float | None = None
    exit_price: float | None = None
    result_r: float | None = None
    pnl: float | None = None
    screenshot: str | None = None
    notes: str | None = None
    tags: list[str] = []


@app.post("/journal")
def create_journal_entry(body: JournalEntry, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    result = db.table("journal_entries").insert({
        "traded_at": body.traded_at.isoformat(),
        "symbol": body.symbol,
        "direction": body.direction,
        "lots": body.lots,
        "entry_price": body.entry_price,
        "stop_price": body.stop_price,
        "target_price": body.target_price,
        "exit_price": body.exit_price,
        "result_r": body.result_r,
        "pnl": body.pnl,
        "screenshot": body.screenshot,
        "notes": body.notes,
        "tags": body.tags,
    }).execute()
    return result.data[0]


@app.get("/journal")
def list_journal_entries(user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    rows = db.table("journal_entries").select("*").order("traded_at", desc=True).execute().data
    for row in rows:
        if row.get("screenshot"):
            row["has_screenshot"] = True
    return rows


@app.get("/journal/{entry_id}")
def get_journal_entry(entry_id: str, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    rows = db.table("journal_entries").select("*").eq("id", entry_id).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Eintrag nicht gefunden")
    return rows[0]


@app.delete("/journal/{entry_id}")
def delete_journal_entry(entry_id: str, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    result = db.table("journal_entries").delete().eq("id", entry_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="Eintrag nicht gefunden")
    return {"deleted": entry_id}


@app.patch("/journal/{entry_id}")
def update_journal_entry(entry_id: str, body: dict, user: dict = Depends(get_current_user)):
    db = get_db(user["access_token"])
    allowed = {"traded_at", "symbol", "direction", "lots", "entry_price", "stop_price",
               "target_price", "exit_price", "result_r", "pnl", "screenshot", "notes", "tags"}
    update = {k: v for k, v in body.items() if k in allowed}
    if not update:
        raise HTTPException(status_code=400, detail="Keine gültigen Felder")
    result = db.table("journal_entries").update(update).eq("id", entry_id).execute()
    if not result.data:
        raise HTTPException(status_code=404, detail="Eintrag nicht gefunden")
    return result.data[0]


## ── Trading (cTrader MCP / OANDA) ───────────────────────


@app.get("/trading/account")
def trading_account(user: dict = Depends(get_current_user)):
    """Broker-Kontoübersicht (cTrader oder OANDA)."""
    try:
        return broker_service.get_account()
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/trading/positions")
def trading_positions(user: dict = Depends(get_current_user)):
    """Offene Positionen."""
    try:
        return broker_service.get_positions()
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/trading/trades")
def trading_trades(user: dict = Depends(get_current_user)):
    """Offene Trades mit Stop/TP."""
    try:
        return broker_service.get_trades()
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/trading/price/{symbol}")
def trading_price(symbol: str, user: dict = Depends(get_current_user)):
    """Aktueller Bid/Ask vom Broker."""
    try:
        return broker_service.get_price(symbol)
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


class OrderRequest(BaseModel):
    symbol: str
    direction: str = Field(pattern=r"^(long|short)$")
    stop_pips: float = Field(gt=0)
    target_r: float = Field(gt=0, default=1.5)
    risk_pct: float = Field(gt=0, le=2.0, default=0.5)


@app.post("/trading/order")
def trading_order(body: OrderRequest, user: dict = Depends(get_current_user)):
    """Order mit Risk-Engine: berechnet Lotgröße, Stop und Ziel automatisch."""
    from domain.instruments import instrument as get_inst
    from domain.risk import pip_value_usd

    try:
        price_data = broker_service.get_price(body.symbol)
        account = broker_service.get_account()
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))

    inst = get_inst(body.symbol)
    balance = account["balance"]
    risk_amount = balance * body.risk_pct / 100
    pv = pip_value_usd(body.symbol, price_data["bid"])

    lots = risk_amount / (body.stop_pips * pv)

    # cTrader volume = lots × lotSize × 100 (lotSize hängt vom Instrument ab)
    lot_size = 100_000 if inst.kind == "fx" else (100 if inst.kind == "metal" else 1)
    volume = int(lots * lot_size * 100)

    # Stop/TP als Preis-Distanz (für relative MCP-Parameter)
    stop_distance = body.stop_pips * inst.pip
    tp_distance = body.stop_pips * body.target_r * inst.pip

    if body.direction == "long":
        entry = price_data["ask"]
        stop_loss_price = round(entry - stop_distance, inst.digits)
        take_profit_price = round(entry + tp_distance, inst.digits)
    else:
        entry = price_data["bid"]
        stop_loss_price = round(entry + stop_distance, inst.digits)
        take_profit_price = round(entry - tp_distance, inst.digits)
        volume = -volume

    try:
        result = broker_service.place_order(
            symbol=body.symbol,
            units=volume,
            stop_loss=stop_distance,
            take_profit=tp_distance,
        )
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))

    return {
        **result,
        "risk_pct": body.risk_pct,
        "risk_amount": round(risk_amount, 2),
        "lots": round(lots, 2),
        "stop_loss": stop_loss_price,
        "take_profit": take_profit_price,
        "stop_pips": body.stop_pips,
        "target_r": body.target_r,
    }


@app.get("/trading/deals")
def trading_deals(
    from_ts: str | None = None,
    to_ts: str | None = None,
    user: dict = Depends(get_current_user),
):
    """Abgeschlossene Trades (für Journal-Import)."""
    try:
        return broker_service.get_deals(from_ts, to_ts)
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.post("/journal/import-deals")
def import_deals_to_journal(user: dict = Depends(get_current_user)):
    """Deals der letzten 30 Tage aus cTrader holen und als Journal-Einträge anlegen."""
    try:
        deals = broker_service.get_deals_for_journal(days=30)
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))

    if not deals:
        return {"imported": 0, "skipped": 0, "message": "Keine Deals gefunden"}

    db = get_db(user["access_token"])
    existing = db.table("journal_entries").select("tags").execute().data
    existing_ids: set[str] = set()
    for row in existing:
        for tag in (row.get("tags") or []):
            if tag.startswith("ctrader:"):
                existing_ids.add(tag)

    imported = 0
    skipped = 0
    for deal in deals:
        tag = f"ctrader:{deal['ctrader_deal_id']}"
        if tag in existing_ids:
            skipped += 1
            continue

        db.table("journal_entries").insert({
            "traded_at": deal["traded_at"],
            "symbol": deal["symbol"],
            "direction": deal["direction"],
            "lots": deal["lots"],
            "entry_price": deal["entry_price"],
            "exit_price": deal.get("exit_price"),
            "stop_price": deal.get("stop_price"),
            "target_price": deal.get("target_price"),
            "pnl": deal.get("pnl"),
            "notes": f"Auto-Import aus cTrader (Position {deal['ctrader_deal_id']})",
            "tags": [tag, "auto-import"],
        }).execute()
        imported += 1

    return {"imported": imported, "skipped": skipped}


@app.get("/signals/scan")
def scan_signals(user: dict = Depends(get_current_user)):
    """Signal-Scan: Live-Kerzen + aktive Strategie → heutige Signale pro Session."""
    import pandas as pd
    from domain.signals import evaluate_days
    from domain.strategy import StrategySpec

    db = get_db(user["access_token"])
    rows = db.table("strategies").select("spec").order("created_at", desc=True).limit(1).execute().data
    if not rows:
        raise HTTPException(status_code=404, detail="Keine Strategie gespeichert")

    spec = StrategySpec.model_validate(rows[0]["spec"])
    now = pd.Timestamp.now(tz="UTC")
    results = []

    for session in spec.sessions:
        try:
            candles = broker_service.get_candles_df(session.symbol, count=500)
        except RuntimeError:
            results.append({
                "session": session.name, "symbol": session.symbol,
                "status": "error", "reason": "Kerzen nicht verfügbar (Markt geschlossen?)",
            })
            continue
        if candles.empty:
            results.append({
                "session": session.name, "symbol": session.symbol,
                "status": "error", "reason": "Keine Kerzen verfügbar",
            })
            continue

        signals = evaluate_days(candles, session, now=now, min_candles=10)
        if signals:
            last = signals[-1]
            results.append(last.model_dump(mode="json"))
        else:
            results.append({
                "session": session.name, "symbol": session.symbol,
                "status": "waiting", "reason": "Kein Handelstag",
            })

    return results


class CloseRequest(BaseModel):
    trade_id: str | None = None
    symbol: str | None = None
    direction: str = "long"


@app.post("/trading/close")
def trading_close(body: CloseRequest, user: dict = Depends(get_current_user)):
    """Trade oder Position schließen."""
    try:
        if body.trade_id:
            return broker_service.close_trade(body.trade_id)
        if body.symbol:
            return broker_service.close_position(body.symbol, body.direction)
        raise HTTPException(status_code=400, detail="trade_id oder symbol angeben")
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e))
