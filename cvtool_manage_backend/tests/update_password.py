#!/usr/bin/env python
import sys
sys.path.insert(0, '.')

from app.core.database import engine
from sqlalchemy.orm import Session
from app.models.user import User
import bcrypt

# Generate the hash
password_hash = bcrypt.hashpw(b'admin123', bcrypt.gensalt()).decode('utf-8')
print(f'Generated hash: {password_hash}')

# Update directly in database
with Session(engine) as session:
    user = session.query(User).filter(User.username == 'admin').first()
    if user:
        user.password_hash = password_hash
        session.commit()
        print('Password hash updated!')
    else:
        print('User not found!')