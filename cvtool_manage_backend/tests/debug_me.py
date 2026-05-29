#!/usr/bin/env python
import sys
sys.path.insert(0, '.')

from app.core.database import engine
from app.repositories.user import UserRepository
from app.core.security import decode_access_token
from sqlalchemy.orm import Session

token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDEiLCJ1c2VybmFtZSI6ImFkbWluIiwiZXhwIjoxNzc5Nzg0NTkxfQ.PoMaP1F1tTUW_f6G95zvwjo4iQASoj0gfwtvz6X_PGU"

print("1. Decoding token...")
payload = decode_access_token(token)
print(f"   Payload: {payload}")

if payload:
    user_id = payload.get("sub")
    print(f"   User ID: {user_id}")
    print(f"   User ID type: {type(user_id)}")

    print("\n2. Querying user from database...")
    with Session(engine) as session:
        user_repo = UserRepository(session)
        user = user_repo.find_by_id(user_id)
        print(f"   User: {user}")
        if user:
            print(f"   Username: {user.username}")
        else:
            print("   User not found - trying with UUID...")
            import uuid
            user = user_repo.find_by_id(uuid.UUID(user_id))
            print(f"   User with UUID: {user}")