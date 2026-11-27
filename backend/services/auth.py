import os
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials


SUPABASE_URL = os.environ["SUPABASE_URL"]
jwks_client = jwt.PyJWKClient(f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json")

ALLOWED_EMAILS: set[str] = set(
    e.strip().lower()
    for e in os.environ.get("ALLOWED_EMAILS", "").split(",")
    if e.strip()
)

bearer = HTTPBearer()

def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    token = creds.credentials
    try:
        signin_key = jwks_client.get_signing_key_from_jwt(token)
        claims = jwt.decode(token, signin_key, algorithms=["ES256"], audience="authenticated")
        claims["access_token"] = token
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Ungültiger oder abgelaufener Token")

    if ALLOWED_EMAILS:
        email = claims.get("email", "").lower()
        if email not in ALLOWED_EMAILS:
            raise HTTPException(status_code=403, detail="Zugriff nicht erlaubt")

    return claims



