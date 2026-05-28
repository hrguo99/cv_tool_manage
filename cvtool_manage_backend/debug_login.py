#!/usr/bin/env python
import sys
sys.path.insert(0, '.')

from app.core.database import engine
from app.repositories.user import UserRepository
from app.core.security import verify_password
from sqlalchemy.orm import Session

with Session(engine) as session:
    user_repo = UserRepository(session)
    user = user_repo.find_by_username('admin')
    print(f'User found: {user}')
    if user:
        print(f'Username: {user.username}')
        print(f'Password hash: {user.password_hash}')
        print(f'Hash repr: {repr(user.password_hash)}')
        print(f'Status: {user.status}')

        # Test verify_password
        try:
            result = verify_password('admin123', user.password_hash)
            print(f'Password verification: {result}')
        except Exception as e:
            print(f'Verify error: {e}')

        # Test direct bcrypt
        import bcrypt
        try:
            hash_bytes = user.password_hash.encode('utf-8') if isinstance(user.password_hash, str) else user.password_hash
            result2 = bcrypt.checkpw(b'admin123', hash_bytes)
            print(f'Direct bcrypt verification: {result2}')
        except Exception as e:
            print(f'Direct bcrypt error: {e}')