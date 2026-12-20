"""cTrader MCP – HTTP-Client für Aperture.

Spricht direkt mit dem cTrader MCP Server (mcp.ctrader.com) über HTTP/JSON-RPC.
Keine zusätzlichen Pakete nötig (nur urllib).
Env: CTRADER_MCP_URL, CTRADER_MCP_TOKEN
"""
from __future__ import annotations

import json
import logging
import os
import urllib.request
import urllib.error
import threading

log = logging.getLogger(__name__)

# ── Konfiguration ──────────────────────────────────────────

DEFAULT_URL = "https://mcp.ctrader.com/trading/mcp"


def _get_url() -> str:
    return os.environ.get("CTRADER_MCP_URL", DEFAULT_URL)


def _get_token() -> str:
    token = os.environ.get("CTRADER_MCP_TOKEN", "")
    if not token:
        raise RuntimeError("CTRADER_MCP_TOKEN muss in .env gesetzt sein")
    return token


# ── MCP-Session ────────────────────────────────────────────


class McpSession:
    """Verwaltet eine initialisierte MCP-Session mit dem cTrader Server."""

    def __init__(self):
        self._session_id: str | None = None
        self._initialized = False
        self._lock = threading.Lock()

    def _raw_call(self, method: str, params: dict | None = None) -> dict:
        url = _get_url()
        token = _get_token()
        body = {"jsonrpc": "2.0", "id": 1, "method": method}
        if params:
            body["params"] = params

        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if self._session_id:
            headers["Mcp-Session-Id"] = self._session_id

        data = json.dumps(body).encode()
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")

        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                new_sid = resp.headers.get("Mcp-Session-Id")
                if new_sid:
                    self._session_id = new_sid
                raw = resp.read().decode()
                for line in raw.split("\n"):
                    if line.startswith("data:"):
                        return json.loads(line[5:])
                return json.loads(raw)
        except urllib.error.HTTPError as e:
            error_body = e.read().decode()
            if "SESSION_REQUIRED" in error_body or "SESSION_EXPIRED" in error_body:
                self._initialized = False
                self._session_id = None
                raise RuntimeError("cTrader Session abgelaufen, wird neu aufgebaut") from None
            raise RuntimeError(f"cTrader MCP {e.code}: {error_body}") from None
        except (TimeoutError, OSError) as e:
            raise RuntimeError(f"cTrader Timeout: Markt evtl. geschlossen ({e})") from None

    def _ensure_init(self):
        if self._initialized:
            return
        with self._lock:
            if self._initialized:
                return
            res = self._raw_call("initialize", {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "aperture-backend", "version": "1.0"},
            })
            if "error" in res:
                raise RuntimeError(f"cTrader Init fehlgeschlagen: {res['error']}")
            self._initialized = True
            log.info("cTrader MCP Session initialisiert: %s", self._session_id)

    def call_tool(self, name: str, arguments: dict | None = None, retry: bool = True) -> dict:
        """MCP-Tool aufrufen, gibt das Ergebnis als dict zurück."""
        self._ensure_init()
        res = self._raw_call("tools/call", {"name": name, "arguments": arguments or {}})

        if "error" in res:
            err = res["error"]
            if retry and ("SESSION" in str(err)):
                self._initialized = False
                self._session_id = None
                return self.call_tool(name, arguments, retry=False)
            raise RuntimeError(f"cTrader {name}: {err.get('message', err)}")

        content = res.get("result", {}).get("content", [])
        for item in content:
            if item.get("type") == "text":
                try:
                    return json.loads(item["text"])
                except json.JSONDecodeError:
                    return {"text": item["text"]}
        return {}


# ── Singleton ──────────────────────────────────────────────

_session: McpSession | None = None
_session_lock = threading.Lock()


def _get_session() -> McpSession:
    global _session
    with _session_lock:
        if _session is None:
            _session = McpSession()
        return _session


# ── Öffentliche API ────────────────────────────────────────


def get_account() -> dict:
    """Kontoübersicht: Balance, Equity, freie Margin."""
    data = _get_session().call_tool("get_balance")
    if "balance" not in data:
        log.warning("get_balance unerwartete Antwort: %s", data)
        raise RuntimeError("Kontodaten nicht verfügbar (Markt geschlossen?)")
    md = data.get("moneyDigits", 2)
    divisor = 10 ** md
    return {
        "balance": data["balance"] / divisor,
        "equity": data["equity"] / divisor,
        "free_margin": data["freeMargin"] / divisor,
        "currency": f"Asset #{data.get('depositAssetId', '?')}",
        "money_digits": md,
        "environment": "ftmo",
    }


def get_price(symbol: str) -> dict:
    """Aktueller Bid/Ask für ein Symbol."""
    data = _get_session().call_tool("get_spot_prices", {"symbolName": [symbol]})
    prices = data.get("prices", [])
    if not prices:
        raise RuntimeError(f"Kein Preis für {symbol}")
    p = prices[0]
    if p.get("error"):
        raise RuntimeError(f"Preis-Fehler {symbol}: {p['error']}")
    bid = p.get("bid", 0) / 100000
    ask = p.get("ask", 0) / 100000
    return {
        "symbol": symbol,
        "bid": bid,
        "ask": ask,
        "spread": round(ask - bid, 6),
    }


def get_positions() -> list[dict]:
    """Alle offenen Positionen."""
    data = _get_session().call_tool("get_positions")
    positions = []
    for pos in data.get("positions", []):
        trade_data = pos.get("tradeData", pos)
        md = pos.get("moneyDigits", 2)
        divisor = 10 ** md
        positions.append({
            "position_id": pos.get("positionId"),
            "symbol": pos.get("symbolName", trade_data.get("symbolName", "?")),
            "direction": "long" if trade_data.get("tradeSide") == "BUY" else "short",
            "volume": pos.get("volume", 0),
            "entry_price": pos.get("entryPrice") or pos.get("price"),
            "unrealized_pl": pos.get("unrealizedPnl", 0) / divisor if pos.get("unrealizedPnl") else 0,
            "stop_loss": pos.get("stopLoss"),
            "take_profit": pos.get("takeProfit"),
            "swap": pos.get("swap", 0) / divisor if pos.get("swap") else 0,
            "commission": pos.get("commission", 0) / divisor if pos.get("commission") else 0,
        })
    return positions


def get_trades() -> list[dict]:
    """Alias für get_positions."""
    return get_positions()


def get_deals(from_ts: str | None = None, to_ts: str | None = None) -> list[dict]:
    """Abgeschlossene Trades (für Journal-Import)."""
    args: dict = {}
    if from_ts:
        args["fromTimestamp"] = from_ts
    if to_ts:
        args["toTimestamp"] = to_ts
    data = _get_session().call_tool("get_deals", args)
    return data.get("deals", [])


def get_deals_for_journal(days: int = 30) -> list[dict]:
    """Deals der letzten N Tage, aufbereitet als Journal-Einträge.

    Gruppiert Deals nach positionId: je Position ein Journal-Eintrag.
    Erster Deal (OPEN) liefert Entry, letzter (CLOSE) liefert Exit + P&L.
    """
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc)
    from_dt = (now - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    to_dt = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    raw = get_deals(from_dt, to_dt)
    if not raw:
        return []

    positions: dict[str, list[dict]] = {}
    for deal in raw:
        pid = str(deal.get("positionId", deal.get("dealId", "")))
        positions.setdefault(pid, []).append(deal)

    entries = []
    for pid, deals in positions.items():
        deals.sort(key=lambda d: d.get("executionTimestamp", d.get("createTimestamp", "")))

        first = deals[0]
        last = deals[-1]

        symbol = first.get("symbolName", "?")
        side = first.get("tradeSide", "BUY")
        direction = "long" if side == "BUY" else "short"

        vol_raw = first.get("filledVolume", first.get("volume", 0))
        lot_size = first.get("lotSize", 100000)
        lots = vol_raw / lot_size / 100 if lot_size else vol_raw

        entry_price = first.get("executionPrice", first.get("price"))
        exit_price = last.get("executionPrice", last.get("price")) if len(deals) > 1 else None

        pnl_raw = sum(d.get("profit", 0) for d in deals)
        commission_raw = sum(d.get("commission", 0) for d in deals)
        swap_raw = sum(d.get("swap", 0) for d in deals)
        md = first.get("moneyDigits", 2)
        divisor = 10 ** md
        pnl = (pnl_raw + commission_raw + swap_raw) / divisor

        ts = first.get("executionTimestamp", first.get("createTimestamp", ""))

        entries.append({
            "ctrader_deal_id": pid,
            "traded_at": ts,
            "symbol": symbol,
            "direction": direction,
            "lots": round(lots, 2),
            "entry_price": entry_price,
            "exit_price": exit_price,
            "pnl": round(pnl, 2),
            "stop_price": first.get("stopLossPrice"),
            "target_price": first.get("takeProfitPrice"),
        })

    return entries


def get_order_history(from_ts: str | None = None, to_ts: str | None = None) -> list[dict]:
    """Order-Historie."""
    args: dict = {}
    if from_ts:
        args["fromTimestamp"] = from_ts
    if to_ts:
        args["toTimestamp"] = to_ts
    data = _get_session().call_tool("get_order_history", args)
    return data.get("orders", [])


def get_symbols(names: list[str] | None = None) -> list[dict]:
    """Symbol-Informationen (digits, Kategorie etc.)."""
    args: dict = {}
    if names:
        args["names"] = names
    data = _get_session().call_tool("get_symbols", args)
    return data.get("symbols", [])


def get_trendbars(symbol: str, period: str = "H_1", count: int = 100) -> list[dict]:
    """Historische OHLCV-Kerzen (Rohformat). Preise sind int / 100000."""
    data = _get_session().call_tool("get_trendbars", {
        "symbolName": symbol,
        "period": period,
        "count": count,
    })
    return data.get("trendbars", [])


def get_candles_df(symbol: str, count: int = 500) -> "pd.DataFrame":
    """M5-Kerzen als pandas DataFrame, selbes Format wie services/market_data.py."""
    import pandas as pd
    bars = get_trendbars(symbol, period="M_5", count=count)
    if not bars:
        return pd.DataFrame(columns=["open", "high", "low", "close", "volume"])
    rows = []
    for b in bars:
        ts = b.get("timestamp", b.get("openTimestamp", ""))
        rows.append({
            "time": pd.Timestamp(ts, tz="UTC") if ts else pd.NaT,
            "open": b.get("open", 0) / 100000,
            "high": b.get("high", 0) / 100000,
            "low": b.get("low", 0) / 100000,
            "close": b.get("close", 0) / 100000,
            "volume": b.get("volume", 0),
        })
    df = pd.DataFrame(rows).set_index("time").sort_index()
    df.index.name = None
    return df


def place_order(
    symbol: str,
    units: int,
    stop_loss: float | None = None,
    take_profit: float | None = None,
) -> dict:
    """Market Order platzieren. units > 0 = Buy, units < 0 = Sell."""
    import uuid
    args: dict = {
        "symbolName": symbol,
        "orderType": "MARKET",
        "tradeSide": "BUY" if units > 0 else "SELL",
        "volume": abs(units),
        "clientOrderId": str(uuid.uuid4())[:8],
    }
    if stop_loss is not None:
        args["relativeStopLoss"] = int(abs(stop_loss) * 100000)
    if take_profit is not None:
        args["relativeTakeProfit"] = int(abs(take_profit) * 100000)
    return _get_session().call_tool("create_order", args)


def close_trade(position_id: str) -> dict:
    """Position schließen."""
    return _get_session().call_tool("close_position", {"positionId": int(position_id)})


def close_position(symbol: str, direction: str = "long") -> dict:
    """Alle Positionen eines Symbols in einer Richtung schließen."""
    positions = get_positions()
    for pos in positions:
        if pos["symbol"].upper() == symbol.upper() and pos["direction"] == direction:
            return close_trade(str(pos["position_id"]))
    raise RuntimeError(f"Keine offene {direction}-Position für {symbol}")
