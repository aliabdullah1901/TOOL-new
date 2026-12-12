FROM mcr.microsoft.com/playwright/python:v1.49.1-noble

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_HOST=0.0.0.0 \
    APP_PORT=8000

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends xvfb xauth && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY config.py models.py browser_engine.py main.py ./
RUN mkdir -p /app/data /app/data/debug

EXPOSE 8000

CMD ["sh", "-c", "if [ \"$(echo ${HEADLESS:-false} | tr '[:upper:]' '[:lower:]')\" = \"false\" ]; then exec xvfb-run -a --server-args=\"-screen 0 1366x768x24\" uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1; else exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000} --workers 1; fi"]
