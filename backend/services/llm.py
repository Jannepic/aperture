import os
import json
from openai import OpenAI
from domain.strategy import StrategySpec
from services.prompts import STRATEGY_PARSER_SYSTEM_PROMPT, STRATEGY_PARSER_USER_TEMPLATE

client = OpenAI(
    base_url="https://openrouter.ai/api/v1",
    api_key=os.environ["OPENROUTER_API_KEY"],
)

SUBMIT_STRATEGY_TOOL: dict = {
    "type": "function",
    "function": {
        "name": "submit_strategy",
        "description": "Gib die aus dem Dokument übersetzte StrategySpec zurück",
        "parameters": StrategySpec.model_json_schema(),
    },
}


def parse_strategy(document_text: str) -> StrategySpec:
    messages = [
        {"role": "system", "content": STRATEGY_PARSER_SYSTEM_PROMPT},
        {"role": "user", "content": STRATEGY_PARSER_USER_TEMPLATE.format(document=document_text)},
    ]

    response = client.chat.completions.create(
        model="openai/gpt-5-mini",
        messages=messages,
        tools=[SUBMIT_STRATEGY_TOOL],
        tool_choice={"type": "function", "function":{"name":"submit_strategy"}},
    )

    arguments_text = response.choices[0].message.tool_calls[0].function.arguments
    arguments_dict = json.loads(arguments_text)
    spec = StrategySpec.model_validate(arguments_dict)
    return spec

TRADE_PARSER_TOOL: dict = {
    "type": "function",
    "function": {
        "name": "submit_trade",
        "description": "Erkannte Trade-Daten aus dem Screenshot",
        "parameters": {
            "type": "object",
            "properties": {
                "traded_at": {"type": "string", "description": "ISO-Datetime des Trade-Einstiegs, z.B. 2026-11-09T15:42:00"},
                "symbol": {"type": "string", "description": "Markt-Symbol in Großbuchstaben, z.B. GBPJPY, XAUUSD"},
                "direction": {"type": "string", "enum": ["long", "short"]},
                "lots": {"type": "number", "description": "Lotgröße"},
                "entry_price": {"type": "number", "description": "Einstiegspreis"},
                "stop_price": {"type": ["number", "null"], "description": "Stop-Loss Preis falls sichtbar"},
                "target_price": {"type": ["number", "null"], "description": "Take-Profit Preis falls sichtbar"},
                "exit_price": {"type": ["number", "null"], "description": "Ausstiegspreis falls Trade geschlossen"},
                "pnl": {"type": ["number", "null"], "description": "Gewinn/Verlust in Kontowährung"},
            },
            "required": ["traded_at", "symbol", "direction", "lots", "entry_price"],
        },
    },
}


def parse_trade_screenshot(image_data_url: str) -> dict:
    response = client.chat.completions.create(
        model="openai/gpt-5-mini",
        messages=[
            {"role": "system", "content": (
                "Du bist ein Trading-Assistent. Analysiere den Screenshot einer Trading-Plattform "
                "(MetaTrader, cTrader, etc.) und extrahiere die Trade-Daten. "
                "buy/long = 'long', sell/short = 'short'. "
                "Preise exakt übernehmen. Symbol ohne Sonderzeichen (z.B. XAUUSD nicht XAU/USD). "
                "P/L als Zahl (negativ bei Verlust). Datum im ISO-Format."
            )},
            {"role": "user", "content": [
                {"type": "text", "text": "Lies die Trade-Daten aus diesem Screenshot:"},
                {"type": "image_url", "image_url": {"url": image_data_url}},
            ]},
        ],
        tools=[TRADE_PARSER_TOOL],
        tool_choice={"type": "function", "function": {"name": "submit_trade"}},
    )
    return json.loads(response.choices[0].message.tool_calls[0].function.arguments)


CHART_PARSER_TOOL: dict = {
    "type": "function",
    "function": {
        "name": "submit_chart_data",
        "description": "Erkannte Chart-Daten (Asia-Range und Bias) aus dem TradingView-Screenshot",
        "parameters": {
            "type": "object",
            "properties": {
                "asia_high": {"type": ["number", "null"], "description": "Höchster Preis in der Asia-Session (01:00–08:59 Berlin)"},
                "asia_low": {"type": ["number", "null"], "description": "Tiefster Preis in der Asia-Session (01:00–08:59 Berlin)"},
                "asia_open": {"type": ["number", "null"], "description": "Open-Preis der ersten Kerze um 01:00"},
                "asia_close": {"type": ["number", "null"], "description": "Close-Preis der letzten Kerze um/vor 08:59"},
                "bias": {"type": ["string", "null"], "enum": ["long", "short", None], "description": "Long wenn Asia Close > Open, Short wenn Close < Open"},
                "symbol": {"type": ["string", "null"], "description": "Erkanntes Symbol (z.B. XAUUSD, GBPJPY)"},
            },
            "required": ["asia_high", "asia_low", "bias"],
        },
    },
}


def parse_chart_screenshot(image_data_url: str, symbol: str = "") -> dict:
    hint = f" Der Markt ist {symbol}." if symbol else ""
    response = client.chat.completions.create(
        model="openai/gpt-5-mini",
        messages=[
            {"role": "system", "content": (
                "Du bist ein Trading-Assistent. Analysiere den Chart-Screenshot."
                + hint + "\n\n"
                "AUFGABE: Bestimme aus dem sichtbaren Chart:\n"
                "1. BIAS (WICHTIGSTE Aufgabe): Schau dir die Kerzen der Asia-Session (ca. 01:00–09:00) an, "
                "also die Kerzen in der linken Hälfte des Charts vor dem Handelstag. "
                "Wenn der Preis in dieser Phase insgesamt GESTIEGEN ist → 'long'. "
                "Wenn der Preis insgesamt GEFALLEN ist → 'short'. "
                "Im Zweifel: schau ob die letzte Kerze vor 09:00 höher oder tiefer schließt als die erste Kerze nach 01:00. "
                "Auch wenn du dir nicht 100% sicher bist – gib deine beste Einschätzung ab, NIEMALS null für bias!\n"
                "2. ASIA-HIGH: der höchste Preis zwischen 01:00 und 09:00. Lies die Y-Achse ab. "
                "Schätze den Wert anhand der Preisachse rechts. Gib lieber eine Näherung als null.\n"
                "3. ASIA-LOW: der tiefste Preis zwischen 01:00 und 09:00. Gleiche Methode.\n\n"
                "WICHTIG: Gib IMMER einen Wert für bias zurück (long oder short), niemals null. "
                "Für asia_high und asia_low: schätze anhand der Y-Achse, gib nur null zurück wenn wirklich "
                "KEINE Preisachse sichtbar ist. Eine ungefähre Zahl ist besser als null."
            )},
            {"role": "user", "content": [
                {"type": "text", "text": "Analysiere diesen Chart – bestimme den Bias (long/short) und lies Asia-High und Asia-Low ab:"},
                {"type": "image_url", "image_url": {"url": image_data_url, "detail": "high"}},
            ]},
        ],
        tools=[CHART_PARSER_TOOL],
        tool_choice={"type": "function", "function": {"name": "submit_chart_data"}},
    )
    return json.loads(response.choices[0].message.tool_calls[0].function.arguments)


def analyze_chart(
    image_data_url: str,
    symbol: str,
    bias: str = "",
    asia_high: float | None = None,
    asia_low: float | None = None,
    phase: str = "",
    phase_warning: str | None = None,
) -> dict:
    context_parts = [f"Markt: {symbol}"]
    if bias:
        context_parts.append(f"Bias: {bias}")
    if asia_high is not None and asia_low is not None:
        context_parts.append(f"Asia-Range: {asia_low} – {asia_high}")
    if phase:
        context_parts.append(f"Aktuelle Phase: {phase}")
    if phase_warning:
        context_parts.append(f"Hinweis: {phase_warning}")
    context = "\n".join(context_parts)

    response = client.chat.completions.create(
        model="openai/gpt-5-mini",
        messages=[
            {"role": "system", "content": (
                "Du bist ein Trading-Analyst für die Trendflow-Strategie (Smart Money Concepts). "
                "Der Trader hat dir seinen aktuellen Prep-Kontext gegeben und einen TradingView-Chart-Screenshot.\n\n"
                "Deine Aufgabe: Analysiere den Chart und gib eine KURZE, PRAKTISCHE Einschätzung.\n\n"
                "Regeln der Strategie:\n"
                "- Order Blocks (farbige Boxen): Blau = bullisch (Long-Zonen), Rot = bearisch (Short-Zonen)\n"
                "- FVGs (Fair Value Gaps): Cyan = bullisch, Orange = bearisch\n"
                "- Gelbe Linien = Vortag Hoch/Tief (starke Reaktionspunkte)\n"
                "- Farbige Hintergründe = Killzones (Violet=Asia, Blau=London, Orange=New York)\n"
                "- Long-Bias → suche blaue Box UNTER dem Preis\n"
                "- Short-Bias → suche rote Box ÜBER dem Preis\n"
                "- Zone + Vortag Hoch/Tief = stärkste Konfluenz\n"
                "- Bestätigungskerze in der Zone abwarten vor Entry\n"
                "- Kein Trade wenn keine passende Zone da ist\n\n"
                "ANTWORTFORMAT (strikt einhalten):\n"
                "📊 Bias: [Passt / Passt nicht] – ein kurzer Grund\n"
                "📍 Zone: [Beschreibung der relevanten Zone oder 'Keine passende Zone']\n"
                "⚠️ Achtung: [Warnung falls nötig, sonst weglassen]\n"
                "✅ Entry: JA – [kurze Begründung] ODER ❌ Entry: NEIN – [kurzer Grund]\n\n"
                "Regeln: Auf Deutsch. Jede Zeile maximal 10 Wörter. Kurz und präzise. "
                "Die letzte Zeile ist IMMER die Entry-Empfehlung (JA oder NEIN)."
            )},
            {"role": "user", "content": [
                {"type": "text", "text": f"Mein Prep-Kontext:\n{context}\n\nAnalysiere bitte diesen Chart:"},
                {"type": "image_url", "image_url": {"url": image_data_url, "detail": "high"}},
            ]},
        ],
    )
    return {"analysis": response.choices[0].message.content}


if __name__ == "__main__":
    spec = parse_strategy(
        "GBPUSD Ausbruch. Asien-Spanne 01:00 bis 08:59, nur bei 15 bis 60 Pips. "
        "Einstieg 09:00 bis 10:30, 2 Pips über Hoch oder unter Tief. Stop Mitte der Spanne, "
        "max. 35 Pips. Ziel 1,5 R. Um 11:30 alles zu. Risiko 0,5 %, Tagesstopp 1,5 %."
    )
    print(spec.model_dump_json(indent=2))