FROM mcr.microsoft.com/playwright/python:v1.49.1-noble

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_HOST=0.0.0.0 \
    APP_PORT=8000

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends curl ca-certificates xvfb xauth && \
    rm -rf /var/lib/apt/lists/* && \
    ARCH="$(dpkg --print-architecture)" && \
    if [ "$ARCH" = "arm64" ]; then WGCF_ARCH="arm64"; WP_ARCH="arm64"; else WGCF_ARCH="amd64"; WP_ARCH="amd64"; fi && \
    curl -fsSL "https://github.com/ViRb3/wgcf/releases/download/v2.3.1/wgcf_2.3.1_linux_${WGCF_ARCH}" -o /usr/local/bin/wgcf && \
    chmod +x /usr/local/bin/wgcf && \
    curl -fsSL "https://github.com/windtf/wireproxy/releases/download/v1.1.3/wireproxy_linux_${WP_ARCH}.tar.gz" | tar -xz -C /usr/local/bin && \
    chmod +x /usr/local/bin/wireproxy

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY config.py models.py browser_engine.py main.py start.sh ./
RUN chmod +x /app/start.sh && mkdir -p /app/data /app/data/debug /app/data/warp

EXPOSE 8000

CMD ["/app/start.sh"]
