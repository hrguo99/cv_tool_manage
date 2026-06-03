from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.api.v1.router import router
from app.core.config import get_settings
from app.core.logging_config import setup_logging, get_logger, global_exception_handler

settings = get_settings()
setup_logging(settings.log_level)
logger = get_logger("app.main")

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register exception handlers
app.add_exception_handler(StarletteHTTPException, lambda req, exc: JSONResponse(
    status_code=exc.status_code,
    content={"code": exc.status_code, "message": exc.detail}
))
app.add_exception_handler(RequestValidationError, lambda req, exc: JSONResponse(
    status_code=422,
    content={"code": 422, "message": "请求参数错误", "detail": str(exc)}
))
app.add_exception_handler(Exception, global_exception_handler)

app.include_router(router)
logger.info("Application started", extra={"version": "1.0.0"})


@app.on_event("startup")
async def startup_event():
    logger.info("API server starting", extra={"host": "0.0.0.0", "port": 8080})


@app.on_event("shutdown")
async def shutdown_event():
    from app.core.cache import close as close_cache
    close_cache()
    logger.info("API server shutting down")


@app.get("/health")
async def health_check():
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8080, reload=True)