"""cTrader Open API v2 – Anbindung für Aperture.

Eigener SSL-Socket-Client (kein Twisted), thread-safe für FastAPI.
Benötigtes Paket: pip install ctrader-open-api
Env: CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET, CTRADER_ACCESS_TOKEN,
     CTRADER_ACCOUNT_ID, CTRADER_ENV (demo|live)
"""
from __future__ import annotations

import logging
import os
import socket
import ssl
import struct
import threading
import time
from dataclasses import dataclass, field

log = logging.getLogger(__name__)

# ── Lazy Protobuf-Imports ──────────────────────────────────

_api = None   # OpenApiMessages_pb2
_common = None  # OpenApiCommonMessages_pb2


def _ensure_proto():
    global _api, _common
    if _api is not None:
        return
    try:
        from ctrader_open_api.messages import OpenApiMessages_pb2 as api
        from ctrader_open_api.messages import OpenApiCommonMessages_pb2 as common
        _api = api
        _common = common
    except ImportError:
        raise RuntimeError(
            "ctrader-open-api nicht installiert. Bitte ausführen:\n"
            "  pip install ctrader-open-api"
        ) from None


# ── Konfiguration ──────────────────────────────────────────

HOSTS = {
    "demo": "demo.ctraderapi.com",
    "live": "live.ctraderapi.com",
}
PORT = 5035

SYMBOL_NAMES = {
    "GBPUSD": "GBPUSD", "GBPJPY": "GBPJPY", "USDJPY": "USDJPY",
    "XAUUSD": "XAUUSD", "XAGUSD": "XAGUSD", "EURUSD": "EURUSD",
}


@dataclass
class CTraderConfig:
    client_id: str
    client_secret: str
    access_token: str
    account_id: int
    host: str
    env: str


def _config() -> CTraderConfig:
    client_id = os.environ.get("CTRADER_CLIENT_ID", "")
    client_secret = os.environ.get("CTRADER_CLIENT_SECRET", "")
    access_token = os.environ.get("CTRADER_ACCESS_TOKEN", "")
    account_id = os.environ.get("CTRADER_ACCOUNT_ID", "")
    env = os.environ.get("CTRADER_ENV", "demo")
    if not all([client_id, client_secret, access_token, account_id]):
        raise RuntimeError(
            "cTrader-Env-Variablen fehlen: CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET, "
            "CTRADER_ACCESS_TOKEN, CTRADER_ACCOUNT_ID"
        )
    host = HOSTS.get(env, HOSTS["demo"])
    return CTraderConfig(
        client_id=client_id, client_secret=client_secret,
        access_token=access_token, account_id=int(account_id),
        host=host, env=env,
    )


# ── Protobuf-Hilfsfunktionen ──────────────────────────────

def _encode(payload_type: int, message, client_msg_id: str = "") -> bytes:
    """Nachricht in das cTrader-Wire-Format verpacken: [4B Länge][ProtoMessage]."""
    _ensure_proto()
    proto_msg = _common.ProtoMessage()
    proto_msg.payloadType = payload_type
    proto_msg.payload = message.SerializeToString()
    if client_msg_id:
        proto_msg.clientMsgId = client_msg_id
    data = proto_msg.SerializeToString()
    return struct.pack("!I", len(data)) + data


def _decode(data: bytes) -> tuple[int, bytes, str]:
    """Wire-Bytes → (payloadType, payload-bytes, clientMsgId)."""
    _ensure_proto()
    proto_msg = _common.ProtoMessage()
    proto_msg.ParseFromString(data)
    return proto_msg.payloadType, proto_msg.payload, proto_msg.clientMsgId


# ── Payload-Type-Konstanten ────────────────────────────────

PT_APP_AUTH_REQ = 2100
PT_APP_AUTH_RES = 2101
PT_ACCOUNT_AUTH_REQ = 2102
PT_ACCOUNT_AUTH_RES = 2103
PT_NEW_ORDER_REQ = 2106
PT_EXECUTION_EVENT = 2126
PT_CLOSE_POSITION_REQ = 2110
PT_TRADER_REQ = 2121
PT_TRADER_RES = 2122
PT_RECONCILE_REQ = 2124
PT_RECONCILE_RES = 2125
PT_SYMBOLS_LIST_REQ = 2114
PT_SYMBOLS_LIST_RES = 2115
PT_SYMBOL_BY_ID_REQ = 2116
PT_SYMBOL_BY_ID_RES = 2117
PT_SUBSCRIBE_SPOTS_REQ = 2127
PT_SPOT_EVENT = 2131
PT_HEARTBEAT = 51
PT_ERROR_RES = 2142
PT_ORDER_ERROR = 2132


# ── Verbindung ─────────────────────────────────────────────


class CTraderConnection:
    """Thread-safe cTrader API-Verbindung mit Background-Reader."""

    def __init__(self):
        self._sock: ssl.SSLSocket | None = None
        self._lock = threading.Lock()       # für send
        self._read_lock = threading.Lock()   # für recv
        self._pending: dict[str, threading.Event] = {}
        self._responses: dict[str, tuple[int, bytes]] = {}
        self._msg_counter = 0
        self._reader_thread: threading.Thread | None = None
        self._running = False
        self._symbols: dict[str, int] = {}  # Name → symbolId
        self._symbol_details: dict[int, dict] = {}
        self._spot_prices: dict[int, dict] = {}  # symbolId → {bid, ask}
        self._config: CTraderConfig | None = None

    # ── Verbindung aufbauen ────────────────────────────────

    def connect(self):
        _ensure_proto()
        self._config = _config()
        ctx = ssl.create_default_context()
        raw = socket.create_connection((self._config.host, PORT), timeout=15)
        self._sock = ctx.wrap_socket(raw, server_hostname=self._config.host)
        self._running = True
        self._reader_thread = threading.Thread(target=self._reader, daemon=True)
        self._reader_thread.start()
        self._app_auth()
        self._account_auth()
        self._load_symbols()
        log.info("cTrader verbunden (%s, Account %s)", self._config.env, self._config.account_id)

    def disconnect(self):
        self._running = False
        if self._sock:
            try:
                self._sock.close()
            except Exception:
                pass
            self._sock = None

    @property
    def connected(self) -> bool:
        return self._running and self._sock is not None

    # ── Senden / Empfangen ─────────────────────────────────

    def _send(self, payload_type: int, message, msg_id: str = ""):
        data = _encode(payload_type, message, msg_id)
        with self._lock:
            self._sock.sendall(data)

    def _recv_message(self) -> tuple[int, bytes, str] | None:
        try:
            header = self._recv_exact(4)
            if not header:
                return None
            length = struct.unpack("!I", header)[0]
            data = self._recv_exact(length)
            if not data:
                return None
            return _decode(data)
        except (ConnectionError, ssl.SSLError, OSError):
            return None

    def _recv_exact(self, n: int) -> bytes | None:
        buf = bytearray()
        while len(buf) < n:
            chunk = self._sock.recv(n - len(buf))
            if not chunk:
                return None
            buf.extend(chunk)
        return bytes(buf)

    def _reader(self):
        """Background-Thread: liest Nachrichten und dispatcht sie."""
        while self._running:
            result = self._recv_message()
            if result is None:
                if self._running:
                    log.warning("cTrader-Verbindung verloren")
                    self._running = False
                break

            payload_type, payload, msg_id = result

            if payload_type == PT_HEARTBEAT:
                self._send(PT_HEARTBEAT, _common.ProtoHeartbeatEvent())
                continue

            if payload_type == PT_SPOT_EVENT:
                self._handle_spot(payload)
                continue

            if msg_id and msg_id in self._pending:
                self._responses[msg_id] = (payload_type, payload)
                self._pending[msg_id].set()

    def _request(self, payload_type: int, message, timeout: float = 10) -> tuple[int, bytes]:
        """Nachricht senden und synchron auf Antwort warten."""
        self._msg_counter += 1
        msg_id = str(self._msg_counter)
        event = threading.Event()
        self._pending[msg_id] = event
        self._send(payload_type, message, msg_id)
        if not event.wait(timeout):
            self._pending.pop(msg_id, None)
            raise TimeoutError(f"cTrader Timeout für payloadType {payload_type}")
        self._pending.pop(msg_id, None)
        return self._responses.pop(msg_id)

    # ── Auth ───────────────────────────────────────────────

    def _app_auth(self):
        req = _api.ProtoOAApplicationAuthReq()
        req.clientId = self._config.client_id
        req.clientSecret = self._config.client_secret
        pt, payload = self._request(PT_APP_AUTH_REQ, req)
        if pt == PT_ERROR_RES:
            err = _common.ProtoErrorRes()
            err.ParseFromString(payload)
            raise RuntimeError(f"cTrader App-Auth fehlgeschlagen: {err.description}")

    def _account_auth(self):
        req = _api.ProtoOAAccountAuthReq()
        req.ctidTraderAccountId = self._config.account_id
        req.accessToken = self._config.access_token
        pt, payload = self._request(PT_ACCOUNT_AUTH_REQ, req)
        if pt == PT_ERROR_RES:
            err = _common.ProtoErrorRes()
            err.ParseFromString(payload)
            raise RuntimeError(f"cTrader Account-Auth fehlgeschlagen: {err.description}")

    # ── Symbole laden ──────────────────────────────────────

    def _load_symbols(self):
        req = _api.ProtoOASymbolsListReq()
        req.ctidTraderAccountId = self._config.account_id
        pt, payload = self._request(PT_SYMBOLS_LIST_REQ, req)
        res = _api.ProtoOASymbolsListRes()
        res.ParseFromString(payload)
        for s in res.symbol:
            name = s.symbolName.upper().replace("/", "")
            self._symbols[name] = s.symbolId
            self._symbol_details[s.symbolId] = {
                "symbolId": s.symbolId,
                "name": name,
                "digits": getattr(s, "digits", 5),
                "pipPosition": getattr(s, "pipPosition", 4),
            }

    def symbol_id(self, symbol: str) -> int:
        name = symbol.upper().replace("/", "")
        sid = self._symbols.get(name)
        if sid is None:
            raise ValueError(f"Symbol {symbol} nicht bei cTrader gefunden")
        return sid

    # ── Spot-Preise ────────────────────────────────────────

    def _handle_spot(self, payload: bytes):
        evt = _api.ProtoOASpotEvent()
        evt.ParseFromString(payload)
        sid = evt.symbolId
        current = self._spot_prices.get(sid, {})
        if evt.HasField("bid"):
            current["bid"] = evt.bid
        if evt.HasField("ask"):
            current["ask"] = evt.ask
        current["time"] = time.time()
        self._spot_prices[sid] = current

    def subscribe_spots(self, symbol: str):
        sid = self.symbol_id(symbol)
        req = _api.ProtoOASubscribeSpotsReq()
        req.ctidTraderAccountId = self._config.account_id
        req.symbolId.append(sid)
        self._send(PT_SUBSCRIBE_SPOTS_REQ, req)

    def get_spot(self, symbol: str, timeout: float = 5) -> dict:
        sid = self.symbol_id(symbol)
        if sid not in self._spot_prices:
            self.subscribe_spots(symbol)
            deadline = time.time() + timeout
            while sid not in self._spot_prices and time.time() < deadline:
                time.sleep(0.1)
        spot = self._spot_prices.get(sid)
        if not spot or "bid" not in spot:
            raise RuntimeError(f"Kein Preis für {symbol}")
        details = self._symbol_details.get(sid, {})
        divisor = 10 ** details.get("digits", 5)
        return {
            "symbol": symbol,
            "bid": spot["bid"] / divisor,
            "ask": spot["ask"] / divisor,
            "spread": (spot.get("ask", 0) - spot.get("bid", 0)) / divisor,
        }

    # ── Konto-Info ─────────────────────────────────────────

    def get_trader(self) -> dict:
        req = _api.ProtoOATraderReq()
        req.ctidTraderAccountId = self._config.account_id
        pt, payload = self._request(PT_TRADER_REQ, req)
        res = _api.ProtoOATraderRes()
        res.ParseFromString(payload)
        t = res.trader
        return {
            "balance": t.balance / 100,  # cTrader gibt Cents
            "equity": getattr(t, "equity", t.balance) / 100,
            "currency": getattr(t, "depositAssetId", "USD"),
            "leverage": getattr(t, "leverageInCents", 10000) / 100,
            "environment": self._config.env,
            "account_id": self._config.account_id,
        }

    # ── Positionen ─────────────────────────────────────────

    def get_positions(self) -> list[dict]:
        req = _api.ProtoOAReconcileReq()
        req.ctidTraderAccountId = self._config.account_id
        pt, payload = self._request(PT_RECONCILE_REQ, req)
        res = _api.ProtoOAReconcileRes()
        res.ParseFromString(payload)

        positions = []
        for pos in res.position:
            sid = pos.tradeData.symbolId
            details = self._symbol_details.get(sid, {})
            name = details.get("name", str(sid))
            divisor = 10 ** details.get("digits", 5)
            is_long = pos.tradeData.tradeSide == _api.BUY
            positions.append({
                "position_id": pos.positionId,
                "symbol": name,
                "direction": "long" if is_long else "short",
                "volume": pos.tradeData.volume / 100,  # in Lots (cTrader: volume in cents)
                "entry_price": pos.price / divisor if hasattr(pos, "price") else 0,
                "unrealized_pl": getattr(pos, "swap", 0) / 100,
                "stop_loss": pos.stopLoss / divisor if pos.HasField("stopLoss") else None,
                "take_profit": pos.takeProfit / divisor if pos.HasField("takeProfit") else None,
                "open_time": pos.tradeData.openTimestamp,
            })
        return positions

    # ── Order platzieren ───────────────────────────────────

    def place_order(
        self,
        symbol: str,
        volume: int,
        stop_loss: float | None = None,
        take_profit: float | None = None,
    ) -> dict:
        """Market Order. volume in cTrader-Units (Lots × 100). Positiv = Buy, negativ = Sell."""
        sid = self.symbol_id(symbol)
        details = self._symbol_details.get(sid, {})
        divisor = 10 ** details.get("digits", 5)

        req = _api.ProtoOANewOrderReq()
        req.ctidTraderAccountId = self._config.account_id
        req.symbolId = sid
        req.orderType = _api.MARKET
        req.tradeSide = _api.BUY if volume > 0 else _api.SELL
        req.volume = abs(volume)

        if stop_loss is not None:
            req.stopLoss = round(stop_loss * divisor)
            req.stopLossTriggerMethod = _api.TRADE
        if take_profit is not None:
            req.takeProfit = round(take_profit * divisor)

        pt, payload = self._request(PT_NEW_ORDER_REQ, req, timeout=15)

        if pt == PT_ORDER_ERROR:
            err = _api.ProtoOAOrderErrorEvent()
            err.ParseFromString(payload)
            return {"status": "error", "reason": err.description}

        if pt == PT_EXECUTION_EVENT:
            evt = _api.ProtoOAExecutionEvent()
            evt.ParseFromString(payload)
            return {
                "status": "filled",
                "position_id": evt.position.positionId if evt.HasField("position") else None,
                "price": evt.position.price / divisor if evt.HasField("position") else 0,
                "volume": abs(volume),
                "symbol": symbol,
                "direction": "long" if volume > 0 else "short",
            }

        return {"status": "unknown", "payloadType": pt}

    # ── Position schließen ─────────────────────────────────

    def close_position(self, position_id: int, volume: int | None = None) -> dict:
        req = _api.ProtoOAClosePositionReq()
        req.ctidTraderAccountId = self._config.account_id
        req.positionId = position_id
        if volume is not None:
            req.volume = volume

        pt, payload = self._request(PT_CLOSE_POSITION_REQ, req, timeout=15)

        if pt == PT_EXECUTION_EVENT:
            evt = _api.ProtoOAExecutionEvent()
            evt.ParseFromString(payload)
            details = self._symbol_details.get(
                evt.position.tradeData.symbolId if evt.HasField("position") else 0, {}
            )
            divisor = 10 ** details.get("digits", 5)
            return {
                "status": "closed",
                "position_id": position_id,
                "price": evt.position.price / divisor if evt.HasField("position") else 0,
            }

        if pt == PT_ORDER_ERROR:
            err = _api.ProtoOAOrderErrorEvent()
            err.ParseFromString(payload)
            return {"status": "error", "reason": err.description}

        return {"status": "unknown", "payloadType": pt}


# ── Singleton ──────────────────────────────────────────────

_connection: CTraderConnection | None = None
_conn_lock = threading.Lock()


def _get_conn() -> CTraderConnection:
    global _connection
    with _conn_lock:
        if _connection is None or not _connection.connected:
            _connection = CTraderConnection()
            _connection.connect()
        return _connection


# ── Öffentliche API (gleiche Signatur wie oanda.py) ────────


def get_account() -> dict:
    return _get_conn().get_trader()


def get_price(symbol: str) -> dict:
    return _get_conn().get_spot(symbol)


def get_positions() -> list[dict]:
    return _get_conn().get_positions()


def get_trades() -> list[dict]:
    return get_positions()


def place_order(
    symbol: str,
    units: int,
    stop_loss: float | None = None,
    take_profit: float | None = None,
) -> dict:
    volume = abs(units) * 100  # Lots → cTrader volume (cents of lots)
    if units < 0:
        volume = -volume
    return _get_conn().place_order(symbol, volume, stop_loss, take_profit)


def close_trade(trade_id: str) -> dict:
    return _get_conn().close_position(int(trade_id))


def close_position(symbol: str, direction: str = "long") -> dict:
    positions = get_positions()
    for pos in positions:
        if pos["symbol"].upper() == symbol.upper() and pos["direction"] == direction:
            return _get_conn().close_position(pos["position_id"])
    raise RuntimeError(f"Keine offene {direction}-Position für {symbol}")
