from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from domain.strategy import StrategySpec
from services.auth import get_current_user
from services.llm import parse_strategy
from services.db import get_db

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