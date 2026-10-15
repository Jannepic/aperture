import os
import jwt
from fastapi import Depends, HTTPException
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials


SUPABASE_URL = os.environ["SUPABASE_URL"]
jwks_client = jwt.PyJWKClient(f"{SUPABASE_URL}/auth/v1/.well-known/jwks.json")


bearer = HTTPBearer()

def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)) -> dict:
    token = creds.credentials
    try:
        signin_key = jwks_client.get_signing_key_from_jwt(token)
        claims = jwt.decode(token, signin_key, algorithms=["ES256"], audience="authenticated")
        claims["access_token"] = token
        return claims
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Ungültiger oder abgelaufener Token")



