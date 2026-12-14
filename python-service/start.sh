#!/usr/bin/env bash
set -u

WARP_DIR="/app/data/warp"
mkdir -p "$WARP_DIR" /app/data/debug

if [ "$(echo "${WARP_ENABLED:-false}" | tr '[:upper:]' '[:lower:]')" = "true" ]; then
    echo "[startup] Initializing Cloudflare WARP userspace proxy (wgcf + wireproxy)..."
    if [ ! -f "$WARP_DIR/wireproxy.conf" ]; then
        if (cd "$WARP_DIR" && wgcf register --accept-tos && wgcf generate); then
            python3 - <<'PY'
from pathlib import Path

profile = Path("/app/data/warp/wgcf-profile.conf").read_text(encoding="utf-8")
lines = []
for line in profile.splitlines():
    stripped = line.strip()
    if stripped.startswith("Address ="):
        ipv4 = [part.strip() for part in stripped.split("=", 1)[1].split(",") if ":" not in part]
        if ipv4:
            lines.append(f"Address = {', '.join(ipv4)}")
        continue
    if stripped.startswith("AllowedIPs ="):
        ipv4 = [part.strip() for part in stripped.split("=", 1)[1].split(",") if ":" not in part]
        if ipv4:
            lines.append(f"AllowedIPs = {', '.join(ipv4)}")
        continue
    if stripped.startswith("DNS ="):
        lines.append("DNS = 1.1.1.1, 1.0.0.1")
        continue
    lines.append(line)
    if stripped == "[Interface]":
        lines.append("MTU = 1280")

lines.extend([
    "",
    "[http]",
    "BindAddress = 127.0.0.1:40000",
    "",
    "[Socks5]",
    "BindAddress = 127.0.0.1:40001",
    "",
])
Path("/app/data/warp/wireproxy.conf").write_text("\n".join(lines), encoding="utf-8")
PY
            echo "[startup] Cloudflare WARP wireproxy config generated."
        else
            echo "[startup] WARNING: wgcf registration failed; continuing without WARP fallback."
        fi
    fi

    if [ -f "$WARP_DIR/wireproxy.conf" ]; then
        wireproxy -c "$WARP_DIR/wireproxy.conf" >/app/data/warp/wireproxy.log 2>&1 &
        sleep 1
        echo "[startup] wireproxy started on 127.0.0.1:40000 (HTTP) / 127.0.0.1:40001 (SOCKS5)."
    fi
fi

if [ "$(echo "${HEADLESS:-true}" | tr '[:upper:]' '[:lower:]')" = "false" ]; then
    rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
    Xvfb :99 -screen 0 1366x768x24 -nolisten tcp -ac >/app/data/xvfb.log 2>&1 &
    export DISPLAY=:99
    sleep 1
    echo "[startup] Xvfb started directly on DISPLAY=:99."
fi

PORT_TO_BIND="${PORT:-8000}"
echo "[startup] Launching uvicorn on 0.0.0.0:${PORT_TO_BIND}..."
exec uvicorn main:app --host 0.0.0.0 --port "${PORT_TO_BIND}" --workers 1
