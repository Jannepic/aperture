from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from domain.strategy import StrategySpec
from services.auth import get_current_user
from services.llm import parse_strategy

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


# Strategie-Text → vom LLM übersetzte und geprüfte StrategySpec
@app.post("/strategies/parse")
def parse(body: ParseRequest, user: dict = Depends(get_current_user)) -> StrategySpec:
    return parse_strategy(body.document)
