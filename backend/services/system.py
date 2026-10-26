"""Aktive Strategie: aktivieren, Status abfragen, archivieren.

Pro User gibt es höchstens eine aktive Strategie. Alles im System (Backtest, Evolution,
Regime-Filter, Live-Ansicht) bezieht sich darauf. Beim Wechsel wird der alte Zustand
archiviert.
"""

from services.db import get_db


def get_active(token: str) -> dict | None:
    db = get_db(token)
    rows = db.table("active_strategy").select("*, strategies(*)").execute()
    return rows.data[0] if rows.data else None


def activate(token: str, strategy_id: str, account_size: float = 100_000) -> dict:
    db = get_db(token)

    old_rows = db.table("active_strategy").select("*").execute()
    old = old_rows.data[0] if old_rows.data else None
    if old:
        db.table("strategy_archive").insert({
            "strategy_id": old["strategy_id"],
            "activated_at": old["activated_at"],
            "account_size": old["account_size"],
            "final_state": old.get("state", {}),
        }).execute()
        db.table("active_strategy").delete().eq("user_id", old["user_id"]).execute()

    row = db.table("active_strategy").insert({
        "strategy_id": strategy_id,
        "account_size": account_size,
        "state": {},
    }).execute()
    return row.data[0]


def reset(token: str) -> dict | None:
    db = get_db(token)
    old_rows = db.table("active_strategy").select("*").execute()
    old = old_rows.data[0] if old_rows.data else None
    if not old:
        return None

    archive = db.table("strategy_archive").insert({
        "strategy_id": old["strategy_id"],
        "activated_at": old["activated_at"],
        "account_size": old["account_size"],
        "final_state": old.get("state", {}),
    }).execute()
    db.table("active_strategy").delete().eq("user_id", old["user_id"]).execute()
    return archive.data[0]


def get_archive(token: str) -> list[dict]:
    db = get_db(token)
    rows = (db.table("strategy_archive")
            .select("*, strategies(name, spec)")
            .order("deactivated_at", desc=True)
            .execute())
    return rows.data


def update_state(token: str, state: dict) -> None:
    db = get_db(token)
    db.table("active_strategy").update({"state": state}).execute()
