import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

from browser_engine import LookupFailedError, MidasbuyBrowserEngine
from config import Settings, get_settings
from models import (
    PlayerLookupError,
    PlayerLookupRequest,
    PlayerLookupResponse,
    PlayerLookupSuccess,
    validate_player_id_value,
)

settings = get_settings()

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("midasbuy-api")

browser_engine = MidasbuyBrowserEngine(settings)


async def _warmup_browser() -> None:
    try:
        await browser_engine.ensure_started()
    except Exception:
        logger.exception("Background browser warmup failed; will retry on first request.")


@asynccontextmanager
async def lifespan(_: FastAPI):
    warmup_task = asyncio.create_task(_warmup_browser())
    try:
        yield
    finally:
        if not warmup_task.done():
            warmup_task.cancel()
        await browser_engine.stop()


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="High-fidelity Playwright Stealth microservice for Midasbuy PUBG Mobile player verification.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


async def verify_api_key(
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
    cfg: Settings = Depends(get_settings),
) -> None:
    if cfg.API_KEY and x_api_key != cfg.API_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-API-Key header.",
        )


async def _execute_lookup(player_id: str) -> JSONResponse:
    try:
        validated_id = validate_player_id_value(player_id)
    except ValueError as exc:
        payload = PlayerLookupError(message=str(exc))
        return JSONResponse(status_code=400, content=payload.model_dump())

    try:
        nickname = await browser_engine.lookup_player_nickname(validated_id)
        payload = PlayerLookupSuccess(nickname=nickname)
        return JSONResponse(status_code=200, content=payload.model_dump())
    except LookupFailedError as exc:
        payload = PlayerLookupError(message=str(exc))
        return JSONResponse(status_code=422, content=payload.model_dump())
    except Exception as exc:
        logger.exception("Unhandled error during lookup for player_id=%s", validated_id)
        payload = PlayerLookupError(message=f"Internal lookup error: {exc}")
        return JSONResponse(status_code=500, content=payload.model_dump())


@app.get("/health", tags=["Operations"])
async def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/debug/routes", tags=["Debug"])
async def debug_routes() -> dict[str, object]:
    """Inspect configured proxy/WARP/direct exit IPs and Midasbuy HTTP status (credentials masked)."""
    routes = await browser_engine.probe_routes()
    return {"routes": routes}


@app.get("/debug/latest.png", tags=["Debug"])
async def get_latest_debug_screenshot():
    """Return the most recent error screenshot PNG captured by Playwright."""
    latest_path = settings.DEBUG_DIR / "latest_error.png"
    if not latest_path.exists():
        return JSONResponse(
            status_code=404,
            content={"status": "error", "message": "No error debug screenshot captured yet."},
        )
    return FileResponse(latest_path, media_type="image/png", filename="latest_error.png")


@app.get("/debug/screenshots", tags=["Debug"])
async def list_debug_screenshots() -> dict[str, list[str]]:
    """List captured error debug PNG filenames sorted newest first."""
    if not settings.DEBUG_DIR.exists():
        return {"screenshots": []}
    files = sorted(
        (p.name for p in settings.DEBUG_DIR.glob("*.png")),
        reverse=True,
    )
    return {"screenshots": files}


@app.get("/debug/screenshots/{filename}", tags=["Debug"])
async def get_debug_screenshot_by_name(filename: str):
    """Serve a specific debug PNG screenshot by safe filename."""
    safe_name = Path(filename).name
    if safe_name != filename or not safe_name.endswith(".png"):
        return JSONResponse(
            status_code=400,
            content={"status": "error", "message": "Invalid screenshot filename."},
        )
    target_path = settings.DEBUG_DIR / safe_name
    if not target_path.exists():
        return JSONResponse(
            status_code=404,
            content={"status": "error", "message": "Debug screenshot not found."},
        )
    return FileResponse(target_path, media_type="image/png", filename=safe_name)


@app.get(
    "/api/v1/player/{player_id}",
    response_model=PlayerLookupResponse,
    tags=["Player Lookup"],
    dependencies=[Depends(verify_api_key)],
)
async def lookup_player_get_path(player_id: str) -> JSONResponse:
    """Lookup PUBG Mobile player nickname via path parameter."""
    return await _execute_lookup(player_id)


@app.get(
    "/api/v1/player",
    response_model=PlayerLookupResponse,
    tags=["Player Lookup"],
    dependencies=[Depends(verify_api_key)],
)
async def lookup_player_get_query(
    player_id: str = Query(..., description="Numeric PUBG Mobile Player ID"),
) -> JSONResponse:
    """Lookup PUBG Mobile player nickname via query parameter."""
    return await _execute_lookup(player_id)


@app.post(
    "/api/v1/player/lookup",
    response_model=PlayerLookupResponse,
    tags=["Player Lookup"],
    dependencies=[Depends(verify_api_key)],
)
async def lookup_player_post(body: PlayerLookupRequest) -> JSONResponse:
    """Lookup PUBG Mobile player nickname via JSON POST body (recommended for Android clients)."""
    return await _execute_lookup(body.player_id)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=settings.APP_HOST,
        port=settings.APP_PORT,
        workers=1,  # Keep 1 worker per process so Playwright browser pool stays shared
        log_level=settings.LOG_LEVEL.lower(),
    )
