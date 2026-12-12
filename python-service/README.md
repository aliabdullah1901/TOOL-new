# Midasbuy Browser Simulation Microservice

Production-ready FastAPI + Playwright Stealth service for verifying PUBG Mobile Player IDs against the Midasbuy PK redemption portal.

## Quick Start (Local)

```bash
cd python-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1
```

## Docker Deployment (Cloud Run / VPS / Railway)

```bash
docker build -t midasbuy-lookup-api .
docker run -d -p 8000:8000 \
  -e HEADLESS=false \
  -e API_KEY="your-secret-android-key" \
  -v $(pwd)/data:/app/data \
  midasbuy-lookup-api
```

## Endpoints

- `GET /health`
- `GET /api/v1/player/{player_id}`
- `GET /api/v1/player?player_id=5123456789`
- `POST /api/v1/player/lookup` with `{ "player_id": "5123456789" }`
- `GET /debug/latest.png` (latest captured error screenshot)
- `GET /debug/screenshots` (list all saved error PNGs)
