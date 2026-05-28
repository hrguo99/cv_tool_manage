"""创建数据库表"""
from sqlalchemy import create_engine
from app.models.base import Base
from app.models import *
from app.core.config import get_settings

settings = get_settings()

def create_tables():
    engine = create_engine(settings.database_url, echo=True)
    Base.metadata.create_all(bind=engine)
    print("表创建完成!")

if __name__ == "__main__":
    create_tables()
