#!/usr/bin/env python
import sys
sys.path.insert(0, '.')

from app.core.database import engine, get_db
from app.services.auth import AuthService
from sqlalchemy.orm import Session

# Test the authentication directly
with Session(engine) as session:
    auth_service = AuthService(session)
    print("Testing authenticate method:")
    result = auth_service.authenticate('admin', 'admin123')
    print(f"Authenticate result: {result}")

    print("\nTesting login method:")
    result = auth_service.login('admin', 'admin123')
    print(f"Login result: {result}")