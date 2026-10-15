import os
from supabase import create_client

def get_db(access_token: str):
    client = create_client(os.environ["SUPABASE_URL"],
                           os.environ["SUPABASE_PUBLISHABLE_KEY"])
    client.postgrest.auth(access_token)
    return client