from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from services.auth import get_current_user

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/health")
def health():
    return{"status":"ok"}

@app.get("/me")
def me(user: dict = Depends(get_current_user)):
    return {"user_id": user["sub"], "email": user.get("email")}