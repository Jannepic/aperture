"""OANDA REST API v20 – Demo- und Live-Anbindung für Aperture.

Verwendet nur urllib (Standard-Bibliothek), keine zusätzlichen Pakete.
Env-Variablen: OANDA_API_KEY, OANDA_ACCOUNT_ID, OANDA_ENV (practice|live).
"""
from __future__ import annotations

import json
import os
import urllib.request
import urllib.error
from dataclasses import dataclass

OANDA_HOSTS = {
    "practice": "https://api-fxpractice.oanda.com",
    "live": "https://api-fxtrade.oanda.com",
}

SYMBOL_MAP = {
    "GBPUSD": "GBP_USD",
    "GBPJPY": "GBP_JPY",
    "USDJPY": "USD_JPY",
    "XAUUSD": "XAU_USD",
    "XAGUSD": "XAG_USD",
    "EURUSD": "EUR_USD",
}
REVERSE_MAP = {v: k for k, v in SYMBOL_MAP.items()}


def _to_oanda(symbol: str) -> str:
    return SYMBOL_MAP.get(symbol, symbol)


def _from_oanda(instrument: str) -> str:
    return REVERSE_MAP.get(instrument, instrument.replace("_", ""))


@dataclass
class OandaConfig:
    api_key: str
    account_id: str
    host: str


def _config() -> OandaConfig:
    api_key = os.environ.get("OANDA_API_KEY", "")
    account_id = os.environ.get("OANDA_ACCOUNT_ID", "")
    env = os.environ.get("OANDA_ENV", "practice")
    if not api_key or not account_id:
        raise RuntimeError("OANDA_API_KEY und OANDA_ACCOUNT_ID müssen in .env gesetzt sein")
    host = OANDA_HOSTS.get(env, OANDA_HOSTS["practice"])
    return OandaConfig(api_key=api_key, account_id=account_id, host=host)


def _request(method: str, path: str, body: dict | None = None) -> dict:
    cfg = _config()
    url = f"{cfg.host}{path}"
    headers = {
        "Authorization": f"Bearer {cfg.api_key}",
        "Content-Type": "application/json",
    }
    data = json.dumps(body).encode() if body else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as e:
        error_body = e.read().decode()
        raise RuntimeError(f"OANDA {e.code}: {error_body}") from None


# ── Konto ──────────────────────────────────────────────────


def get_account() -> dict:
    """Kontoübersicht: Balance, unrealisierte P&L, Margin, offene Trades."""
    cfg = _config()
    data = _request("GET", f"/v3/accounts/{cfg.account_id}/summary")
    acc = data["account"]
    return {
        "balance": float(acc["balance"]),
        "unrealized_pl": float(acc["unrealizedPL"]),
        "nav": float(acc["NAV"]),
        "margin_used": float(acc["marginUsed"]),
        "margin_available": float(acc["marginAvailable"]),
        "open_trade_count": int(acc["openTradeCount"]),
        "currency": acc["currency"],
        "environment": os.environ.get("OANDA_ENV", "practice"),
    }


# ── Preise ─────────────────────────────────────────────────


def get_price(symbol: str) -> dict:
    """Aktueller Bid/Ask für ein Instrument."""
    instrument = _to_oanda(symbol)
    data = _request("GET", f"/v3/accounts/{_config().account_id}/pricing?instruments={instrument}")
    if not data.get("prices"):
        raise RuntimeError(f"Kein Preis für {symbol}")
    p = data["prices"][0]
    bid = float(p["bids"][0]["price"])
    ask = float(p["asks"][0]["price"])
    return {
        "symbol": symbol,
        "bid": bid,
        "ask": ask,
        "spread": round(ask - bid, 6),
        "time": p["time"],
    }


# ── Positionen ─────────────────────────────────────────────


def get_positions() -> list[dict]:
    """Alle offenen Positionen."""
    cfg = _config()
    data = _request("GET", f"/v3/accounts/{cfg.account_id}/openPositions")
    positions = []
    for pos in data.get("positions", []):
        long_units = int(pos["long"]["units"])
        short_units = int(pos["short"]["units"])
        if long_units != 0:
            positions.append({
                "symbol": _from_oanda(pos["instrument"]),
                "instrument": pos["instrument"],
                "direction": "long",
                "units": long_units,
                "unrealized_pl": float(pos["long"]["unrealizedPL"]),
                "avg_price": float(pos["long"].get("averagePrice", 0)),
            })
        if short_units != 0:
            positions.append({
                "symbol": _from_oanda(pos["instrument"]),
                "instrument": pos["instrument"],
                "direction": "short",
                "units": abs(short_units),
                "unrealized_pl": float(pos["short"]["unrealizedPL"]),
                "avg_price": float(pos["short"].get("averagePrice", 0)),
            })
    return positions


# ── Offene Trades (mit Stop/TP Details) ────────────────────


def get_trades() -> list[dict]:
    """Alle offenen Trades mit Stop-Loss und Take-Profit."""
    cfg = _config()
    data = _request("GET", f"/v3/accounts/{cfg.account_id}/openTrades")
    trades = []
    for t in data.get("trades", []):
        units = int(t["currentUnits"])
        trades.append({
            "trade_id": t["id"],
            "symbol": _from_oanda(t["instrument"]),
            "instrument": t["instrument"],
            "direction": "long" if units > 0 else "short",
            "units": abs(units),
            "open_time": t["openTime"],
            "price": float(t["price"]),
            "unrealized_pl": float(t["unrealizedPL"]),
            "stop_loss": float(t["stopLossOrder"]["price"]) if t.get("stopLossOrder") else None,
            "take_profit": float(t["takeProfitOrder"]["price"]) if t.get("takeProfitOrder") else None,
        })
    return trades


# ── Order platzieren ───────────────────────────────────────


def place_order(
    symbol: str,
    units: int,
    stop_loss: float | None = None,
    take_profit: float | None = None,
) -> dict:
    """Market Order platzieren. units > 0 = Long, units < 0 = Short."""
    cfg = _config()
    order: dict = {
        "type": "MARKET",
        "instrument": _to_oanda(symbol),
        "units": str(units),
        "timeInForce": "FOK",
    }
    if stop_loss is not None:
        order["stopLossOnFill"] = {"price": str(stop_loss)}
    if take_profit is not None:
        order["takeProfitOnFill"] = {"price": str(take_profit)}

    data = _request("POST", f"/v3/accounts/{cfg.account_id}/orders", {"order": order})

    if "orderFillTransaction" in data:
        fill = data["orderFillTransaction"]
        return {
            "status": "filled",
            "trade_id": fill.get("tradeOpened", {}).get("tradeID"),
            "price": float(fill["price"]),
            "units": int(fill["units"]),
            "pl": float(fill.get("pl", 0)),
            "instrument": fill["instrument"],
            "symbol": symbol,
            "time": fill["time"],
        }
    if "orderCancelTransaction" in data:
        cancel = data["orderCancelTransaction"]
        return {"status": "cancelled", "reason": cancel.get("reason", "unbekannt")}
    return {"status": "unknown", "raw": data}


# ── Position / Trade schließen ─────────────────────────────


def close_trade(trade_id: str) -> dict:
    """Einen einzelnen Trade schließen."""
    cfg = _config()
    data = _request("PUT", f"/v3/accounts/{cfg.account_id}/trades/{trade_id}/close")
    if "orderFillTransaction" in data:
        fill = data["orderFillTransaction"]
        return {
            "status": "closed",
            "trade_id": trade_id,
            "pl": float(fill.get("pl", 0)),
            "price": float(fill["price"]),
            "time": fill["time"],
        }
    return {"status": "unknown", "raw": data}


def close_position(symbol: str, direction: str = "long") -> dict:
    """Alle Einheiten einer Richtung für ein Symbol schließen."""
    cfg = _config()
    instrument = _to_oanda(symbol)
    body = {}
    if direction == "long":
        body["longUnits"] = "ALL"
    else:
        body["shortUnits"] = "ALL"
    data = _request("PUT", f"/v3/accounts/{cfg.account_id}/positions/{instrument}/close", body)
    if "longOrderFillTransaction" in data or "shortOrderFillTransaction" in data:
        fill = data.get("longOrderFillTransaction") or data.get("shortOrderFillTransaction")
        return {
            "status": "closed",
            "symbol": symbol,
            "direction": direction,
            "pl": float(fill.get("pl", 0)),
            "price": float(fill["price"]),
        }
    return {"status": "unknown", "raw": data}
