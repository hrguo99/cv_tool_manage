# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

CV训练数据管理平台 (CV Training Data Management Platform) backend built with FastAPI + SQLAlchemy 2.0 + PostgreSQL.

## Running the Application

```bash
# Install dependencies
pip install -r requirements.txt

# Run development server
uvicorn app.main:app --host 0.0.0.0 --port 8080 --reload

# Or run directly
python app/main.py
```

## Database Migrations

Migrations use Alembic under `alembic/` directory:

```bash
# Run migrations
alembic upgrade head

# Create a new migration (after model changes)
alembic revision --autogenerate -m "migration name"

# Show current migration
alembic current
```

Database connection configured via `DATABASE_URL` in `.env` (default: `postgresql://postgres:root@localhost:5433/cvtool`).

## Architecture

### Layered Structure
```
app/api/v1/     → Route handlers (FastAPI routers)
app/services/    → Business logic layer
app/repositories/ → Data access layer
app/models/     → SQLAlchemy ORM models
app/schemas/   → Pydantic request/response schemas
app/core/      → Core utilities (config, security, database, dependencies)
```

### Key Patterns
- **Repositories** (`app/repositories/base.py`): Generic `BaseRepository` provides `get_by_id`, `create`, `update`, `soft_delete`, `find_page`. All model repositories inherit from this.
- **Models**: Inherit from `Base` in `app/models/base.py`. Use string UUIDs as primary keys.
- **Auth**: JWT tokens via `app/core/security.py`. Roles and permissions defined in `app/core/dependencies.py`.
- **File Storage**: MinIO client in `app/utils/minio_client.py`.

### Roles & Permissions
Roles are defined in `_get_permissions_by_role()` (`app/core/dependencies.py:76-100`):
- `管理员`: Full access
- `数据管理员`: Data management permissions
- `上传员`: Can only import data
- `质检员`: Can review batches
- `导出人员`: Can export data

## API Routes

All routes are mounted under `/api/v1` via `app/api/v1/router.py`:
- `auth` - Authentication
- `units` - Organizational units
- `users` - User management
- `dashboard` - Dashboard statistics
- `import_batches` - Batch import operations
- `review` - Review workflow
- `assets` - Asset management
- `dataset_versions` - Dataset versioning
- `export_tasks` - Export operations
- `pending_assets` - Pending asset handling
- `stats` - Statistics endpoints

## Configuration

Settings via `app/core/config.py` (Pydantic BaseSettings). Copy `.env.example` to `.env` and configure:
- `DATABASE_URL` - PostgreSQL connection string
- `MINIO_ENDPOINT` - MinIO server address
- `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` - MinIO credentials
- `JWT_SECRET` - **Must be set in production**

## Key Files

| File | Purpose |
|------|---------|
| `app/main.py` | FastAPI app entry point |
| `app/core/database.py` | SQLAlchemy engine/session setup |
| `app/core/dependencies.py` | Auth dependencies (`require_auth`, `require_permission`) |
| `app/core/security.py` | JWT token creation/validation |
| `app/models/base.py` | SQLAlchemy declarative base |