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

if __name__ == "__main__":
    spec = parse_strategy(
        "GBPUSD Ausbruch. Asien-Spanne 01:00 bis 08:59, nur bei 15 bis 60 Pips. "
        "Einstieg 09:00 bis 10:30, 2 Pips über Hoch oder unter Tief. Stop Mitte der Spanne, "
        "max. 35 Pips. Ziel 1,5 R. Um 11:30 alles zu. Risiko 0,5 %, Tagesstopp 1,5 %."
    )
    print(spec.model_dump_json(indent=2))