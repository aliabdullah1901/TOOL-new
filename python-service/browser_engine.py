import asyncio
from datetime import datetime, timezone
import json
import logging
from pathlib import Path
import re
import time
from typing import Any, Optional
from urllib.parse import unquote, urlparse
import urllib.request

from playwright.async_api import (
    Browser,
    BrowserContext,
    Error as PlaywrightError,
    Page,
    Playwright,
    Route,
    TimeoutError as PlaywrightTimeoutError,
    async_playwright,
)

from config import Settings

logger = logging.getLogger(__name__)


class LookupFailedError(Exception):
    """Raised when player verification fails cleanly with an actionable reason."""

    def __init__(self, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.retryable = retryable


class MidasbuyBrowserEngine:
    """
    Manages a shared Playwright Chromium instance with playwright-stealth,
    persistent cookies/localStorage state, and dynamic DOM waiting against
    Midasbuy's Player ID SDK iframe and header DOM.
    """

    COOKIE_ACCEPT_SELECTOR = "text=Accept All Optional Cookies"
    PLAYER_ENTRY_TRIGGER = (
        '[data-id="player_id_entry_outside"], [class*="MidasbuyUI-user_tab_box_"]'
    )
    SDK_IFRAME_SELECTOR = 'iframe[src*="playerid_enter"]'
    SDK_INPUT_SELECTOR = (
        'input[placeholder*="Player ID" i], input:not([type="hidden"])'
    )
    NICKNAME_SELECTOR = '[class*="MidasbuyUI-name_"]'

    BLOCKED_TRACKER_DOMAINS = (
        "googletagmanager.com",
        "doubleclick.net",
        "google-analytics.com",
        "googlesyndication.com",
        "facebook.net",
        "connect.facebook.net",
        "analytics.tiktok.com",
    )

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._playwright: Optional[Playwright] = None
        self._browser: Optional[Browser] = None
        self._semaphore = asyncio.Semaphore(settings.MAX_CONCURRENT_CONTEXTS)
        self._storage_lock = asyncio.Lock()
        self._start_lock = asyncio.Lock()
        self._warp_cache: tuple[float, bool] = (0.0, False)

    async def ensure_started(self) -> None:
        """Idempotently launch Chromium once without blocking FastAPI port binding."""
        if self._browser and self._browser.is_connected():
            return
        async with self._start_lock:
            if self._browser and self._browser.is_connected():
                return
            await self.start()

    async def start(self) -> None:
        """Launch Chromium browser engine."""
        if self._browser and self._browser.is_connected():
            return

        self._playwright = await async_playwright().start()

        launch_args = [
            "--disable-blink-features=AutomationControlled",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-infobars",
            "--disable-gpu",
            "--disable-quic",
            "--disable-extensions",
            "--disable-background-networking",
            "--no-first-run",
            "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
            "--renderer-process-limit=1",
            "--disable-features=IsolateOrigins,site-per-process",
            "--js-flags=--max-old-space-size=160",
            f"--window-size={self.settings.VIEWPORT_WIDTH},{self.settings.VIEWPORT_HEIGHT}",
        ]

        self._browser = await self._playwright.chromium.launch(
            headless=self.settings.HEADLESS,
            channel=self.settings.CHROMIUM_CHANNEL,
            args=launch_args,
        )

        self.settings.STORAGE_STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
        self.settings.DEBUG_DIR.mkdir(parents=True, exist_ok=True)
        logger.info(
            "Playwright Chromium browser engine started (headless=%s).",
            self.settings.HEADLESS,
        )

    async def stop(self) -> None:
        """Gracefully close browser and Playwright on shutdown."""
        if self._browser:
            await self._browser.close()
            self._browser = None
        if self._playwright:
            await self._playwright.stop()
            self._playwright = None
        logger.info("Playwright Chromium browser engine stopped.")

    @staticmethod
    def _sanitize_storage_state(state: dict) -> dict:
        excluded = ("loginrecord_",)
        exact_excluded = {"PAGEDOO_USER", "__RCPreOpenId__"}
        for origin in state.get("origins", []):
            origin["localStorage"] = [
                item
                for item in origin.get("localStorage", [])
                if not any(item.get("name", "").startswith(p) for p in excluded)
                and item.get("name") not in exact_excluded
            ]
        return state

    def _load_storage_state_arg(self) -> Optional[dict]:
        path: Path = self.settings.STORAGE_STATE_PATH
        if path.exists() and path.stat().st_size > 2:
            try:
                parsed = json.loads(path.read_text(encoding="utf-8"))
                return self._sanitize_storage_state(parsed)
            except Exception:
                logger.warning("Corrupted storage state file detected; starting fresh.")
        return None

    @staticmethod
    def _parse_proxy(
        server: Optional[str],
        username: Optional[str] = None,
        password: Optional[str] = None,
    ) -> Optional[dict[str, str]]:
        if not server:
            return None
        raw = server.strip().strip('"').strip("'").strip()
        if not raw:
            return None
        parsed = urlparse(raw)
        if parsed.scheme and parsed.hostname:
            port_part = f":{parsed.port}" if parsed.port else ""
            cfg: dict[str, str] = {"server": f"{parsed.scheme}://{parsed.hostname}{port_part}"}
            user = username or (unquote(parsed.username) if parsed.username else None)
            pwd = password or (unquote(parsed.password) if parsed.password else None)
            if user and pwd:
                cfg["username"] = user
                cfg["password"] = pwd
            return cfg
        cfg = {"server": raw}
        if username and password:
            cfg["username"] = username
            cfg["password"] = password
        return cfg

    def _probe_warp_sync(self) -> bool:
        if not self.settings.WARP_ENABLED or not self.settings.WARP_PROXY_URL:
            return False
        try:
            proxy_handler = urllib.request.ProxyHandler(
                {
                    "http": self.settings.WARP_PROXY_URL,
                    "https": self.settings.WARP_PROXY_URL,
                }
            )
            opener = urllib.request.build_opener(proxy_handler)
            req = urllib.request.Request(
                "https://cloudflare.com/cdn-cgi/trace",
                headers={"User-Agent": self.settings.USER_AGENT},
            )
            with opener.open(req, timeout=3.5) as resp:
                body = resp.read().decode("utf-8", errors="ignore")
                return resp.status == 200 and ("warp=on" in body or "warp=plus" in body)
        except Exception as exc:
            logger.debug("Cloudflare WARP probe unavailable: %s", exc)
            return False

    async def _is_warp_ready(self) -> bool:
        now = time.monotonic()
        cached_at, cached_ok = self._warp_cache
        ttl = 60.0 if cached_ok else 20.0
        if now - cached_at < ttl:
            return cached_ok
        ok = await asyncio.to_thread(self._probe_warp_sync)
        self._warp_cache = (now, ok)
        return ok

    def _probe_single_route_sync(
        self, route_name: str, proxy_cfg: Optional[dict[str, str]]
    ) -> dict[str, Any]:
        result: dict[str, Any] = {"route": route_name}
        try:
            if proxy_cfg:
                server = proxy_cfg["server"]
                if proxy_cfg.get("username") and proxy_cfg.get("password"):
                    parsed = urlparse(server)
                    netloc = f"{proxy_cfg['username']}:{proxy_cfg['password']}@{parsed.hostname}"
                    if parsed.port:
                        netloc += f":{parsed.port}"
                    proxy_url = f"{parsed.scheme}://{netloc}"
                else:
                    proxy_url = server
                opener = urllib.request.build_opener(
                    urllib.request.ProxyHandler({"http": proxy_url, "https": proxy_url})
                )
                result["proxy_host"] = urlparse(server).hostname
            else:
                opener = urllib.request.build_opener()

            ip_req = urllib.request.Request(
                "https://ipv4.webshare.io/",
                headers={"User-Agent": self.settings.USER_AGENT},
            )
            with opener.open(ip_req, timeout=6.0) as resp:
                result["exit_ip"] = resp.read().decode("utf-8", errors="ignore").strip()

            midas_req = urllib.request.Request(
                self.settings.TARGET_URL,
                headers={
                    "User-Agent": self.settings.USER_AGENT,
                    "Accept-Language": "en-PK,en-US;q=0.9,en;q=0.8",
                },
            )
            with opener.open(midas_req, timeout=10.0) as resp:
                html = resp.read(8192).decode("utf-8", errors="ignore")
                title_match = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
                result["midasbuy_http_status"] = resp.status
                result["midasbuy_title"] = title_match.group(1).strip() if title_match else ""
        except Exception as exc:
            result["error"] = str(exc)
        return result

    async def probe_routes(self) -> list[dict[str, Any]]:
        """Safely inspect exit IPs and Midasbuy HTTP reachability across configured routes."""
        candidates: list[tuple[str, Optional[dict[str, str]]]] = []
        primary = self._parse_proxy(
            self.settings.PROXY_SERVER,
            self.settings.PROXY_USERNAME,
            self.settings.PROXY_PASSWORD,
        )
        if primary:
            candidates.append(("primary_proxy", primary))
        warp = self._parse_proxy(self.settings.WARP_PROXY_URL)
        if self.settings.WARP_ENABLED and warp:
            candidates.append(("cloudflare_warp", warp))
        candidates.append(("direct", None))

        return await asyncio.gather(
            *(asyncio.to_thread(self._probe_single_route_sync, name, cfg) for name, cfg in candidates)
        )

    async def _create_stealth_context(
        self, proxy_config: Optional[dict[str, str]] = None
    ) -> BrowserContext:
        if not self._browser:
            raise RuntimeError("Browser engine is not initialized.")

        storage_state = self._load_storage_state_arg()
        context_kwargs: dict[str, Any] = {
            "storage_state": storage_state,
            "user_agent": self.settings.USER_AGENT,
            "viewport": {
                "width": self.settings.VIEWPORT_WIDTH,
                "height": self.settings.VIEWPORT_HEIGHT,
            },
            "locale": self.settings.LOCALE,
            "timezone_id": self.settings.TIMEZONE_ID,
            "device_scale_factor": 1,
            "has_touch": False,
            "is_mobile": False,
            "extra_http_headers": {
                "Accept-Language": "en-PK,en-US;q=0.9,en;q=0.8",
            },
        }
        if proxy_config:
            context_kwargs["proxy"] = proxy_config

        context = await self._browser.new_context(**context_kwargs)

        await context.add_init_script(
            """
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            Object.defineProperty(navigator, 'languages', { get: () => ['en-PK', 'en-US', 'en'] });
            Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
            """
        )

        return context

    async def _persist_storage_state(self, context: BrowserContext) -> None:
        """Persist device/cookie state while stripping cached player ID keys for clean next lookups."""
        async with self._storage_lock:
            raw_state = await context.storage_state()
            sanitized = self._sanitize_storage_state(raw_state)
            self.settings.STORAGE_STATE_PATH.write_text(
                json.dumps(sanitized), encoding="utf-8"
            )

    async def _dismiss_overlays(self, page: Page) -> None:
        overlay_selectors = (
            '[class*="close_button-"]:visible',
            '[data-component-id="pat_face_pop"] [aria-label="Close"]:visible',
            '[class*="MidasbuyUI-close_btn_"]:visible',
            '[aria-label="Close"]:visible',
            self.COOKIE_ACCEPT_SELECTOR,
        )
        iframe_close_selector = '[class*="close" i]:visible, [aria-label*="close" i]:visible'

        for _ in range(5):
            closed_any = False
            for selector in overlay_selectors:
                try:
                    loc = page.locator(selector).first
                    if await loc.is_visible(timeout=400):
                        await loc.click(timeout=1500)
                        closed_any = True
                except PlaywrightTimeoutError:
                    pass
                except Exception:
                    pass

            # Dismiss modals rendered inside open pagedoo activity iframes (e.g. "CONGRATULATIONS")
            for frame in page.frames:
                if frame == page.main_frame:
                    continue
                frame_url = (frame.url or "").lower()
                if "pagedoo" not in frame_url and "/act/" not in frame_url:
                    continue
                try:
                    frame_el = await frame.frame_element()
                    box = await frame_el.bounding_box()
                    if not box or box["x"] < -50 or box["width"] <= 0 or box["height"] <= 0:
                        continue
                    close_btn = frame.locator(iframe_close_selector).first
                    if await close_btn.is_visible(timeout=350):
                        await close_btn.click(timeout=1500)
                        closed_any = True
                except PlaywrightTimeoutError:
                    pass
                except Exception:
                    pass

            if not closed_any:
                break

    async def _hide_stubborn_promo_overlays(self, page: Page) -> None:
        """Fallback: remove known Midasbuy promotional overlays if close buttons failed to dismiss them."""
        try:
            await page.evaluate(
                """
                () => {
                    const promoSelectors = [
                        '.activity-iframe-wrapper.pagedoo-pc.open',
                        '[class*="MidasbuyUI-overlay_"]',
                        '[class*="MidasbuyUI-pop_bg_"]',
                        '[data-component-id="pat_face_pop"]',
                        '[data-component-id="cookie"]',
                    ];
                    for (const sel of promoSelectors) {
                        for (const el of document.querySelectorAll(sel)) {
                            el.style.setProperty('display', 'none', 'important');
                            el.style.setProperty('pointer-events', 'none', 'important');
                        }
                    }
                }
                """
            )
        except Exception:
            pass

    async def _click_entry_with_overlay_retry(self, page: Page) -> None:
        """Click Player ID entry trigger, dismissing late-mounting promo overlays between retries."""
        entry_locator = page.locator(self.PLAYER_ENTRY_TRIGGER).first
        last_exc: Optional[Exception] = None
        for attempt in range(8):
            await self._dismiss_overlays(page)
            if attempt >= 2:
                try:
                    await page.keyboard.press("Escape")
                except Exception:
                    pass
                await self._hide_stubborn_promo_overlays(page)
            try:
                await entry_locator.click(timeout=2500)
                return
            except PlaywrightTimeoutError as exc:
                last_exc = exc
                logger.info(
                    "Entry trigger click intercepted or delayed (attempt %d/8); retrying overlay dismissal.",
                    attempt + 1,
                )
                await asyncio.sleep(0.35)
        if last_exc:
            raise last_exc
        await entry_locator.click(timeout=self.settings.SELECTOR_TIMEOUT_MS)

    async def _handle_route(self, route: Route) -> None:
        await route.abort()

    async def _capture_debug_screenshot(self, page: Page, stage: str) -> Optional[Path]:
        """Save a timestamped debug PNG plus latest_error.png on any lookup failure."""
        try:
            self.settings.DEBUG_DIR.mkdir(parents=True, exist_ok=True)
            timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
            safe_stage = re.sub(r"[^a-zA-Z0-9_-]+", "_", stage).strip("_") or "error"
            timestamped_path = self.settings.DEBUG_DIR / f"error_{timestamp}_{safe_stage}.png"
            latest_path = self.settings.DEBUG_DIR / "latest_error.png"

            try:
                png_bytes = await page.screenshot(full_page=True, timeout=7000)
            except Exception:
                png_bytes = await page.screenshot(full_page=False, timeout=5000)

            timestamped_path.write_bytes(png_bytes)
            latest_path.write_bytes(png_bytes)

            # Retain only the 10 most recent timestamped debug PNGs
            saved_pngs = sorted(
                self.settings.DEBUG_DIR.glob("error_*.png"),
                key=lambda p: p.stat().st_mtime,
                reverse=True,
            )
            for stale_file in saved_pngs[10:]:
                stale_file.unlink(missing_ok=True)

            logger.info(
                "Captured debug screenshot at stage=%s -> %s (also %s)",
                stage,
                timestamped_path,
                latest_path,
            )
            return latest_path
        except Exception as exc:
            logger.warning("Failed to capture debug screenshot at stage=%s: %s", stage, exc)
            return None

    async def lookup_player_nickname(self, player_id: str) -> str:
        """
        Execute live Midasbuy lookup with automatic proxy failover:
        1. Primary configured proxy (PROXY_SERVER) if set
        2. Built-in Cloudflare WARP userspace proxy (WARP_PROXY_URL) if ready
        3. Direct connection fallback
        """
        await self.ensure_started()
        routes: list[tuple[str, Optional[dict[str, str]]]] = []
        primary_proxy = self._parse_proxy(
            self.settings.PROXY_SERVER,
            self.settings.PROXY_USERNAME,
            self.settings.PROXY_PASSWORD,
        )
        if primary_proxy:
            routes.append(("primary_proxy", primary_proxy))

        warp_proxy = self._parse_proxy(self.settings.WARP_PROXY_URL)
        if self.settings.WARP_ENABLED and warp_proxy:
            routes.append(("cloudflare_warp", warp_proxy))

        routes.append(("direct", None))

        async with self._semaphore:
            last_error: Optional[LookupFailedError] = None
            for idx, (route_name, proxy_cfg) in enumerate(routes):
                if route_name == "cloudflare_warp" and not await self._is_warp_ready():
                    logger.info("Skipping 'cloudflare_warp' fallback (not connected).")
                    continue
                try:
                    return await self._lookup_with_route(player_id, route_name, proxy_cfg)
                except LookupFailedError as exc:
                    last_error = exc
                    if not exc.retryable or idx == len(routes) - 1:
                        raise
                    next_route = routes[idx + 1][0]
                    logger.warning(
                        "Route '%s' failed (%s); shifting automatically to '%s'.",
                        route_name,
                        exc,
                        next_route,
                    )
            if last_error:
                raise last_error
            raise LookupFailedError("All lookup routes exhausted.")

    async def _lookup_with_route(
        self,
        player_id: str,
        route_name: str,
        proxy_config: Optional[dict[str, str]],
    ) -> str:
        context = await self._create_stealth_context(proxy_config=proxy_config)
        page = await context.new_page()
        page.set_default_timeout(self.settings.SELECTOR_TIMEOUT_MS)
        page.set_default_navigation_timeout(self.settings.NAVIGATION_TIMEOUT_MS)

        if self.settings.USE_LEGACY_STEALTH_PLUGIN:
            from playwright_stealth import StealthConfig, stealth_async

            await stealth_async(
                page,
                config=StealthConfig(navigator_languages=False),
            )
        await page.route(
            "**/*.{png,jpg,jpeg,gif,webp,woff,woff2,ttf,mp4,webm}",
            self._handle_route,
        )
        await page.route(
            re.compile(
                r"(/act/pagedoo/|/payment-sdk|/balance-verify|/compliance-sdk|aegis\.min\.js|galileotelemetry|googletagmanager\.com|doubleclick\.net|google-analytics\.com|googlesyndication\.com|facebook\.net|tiktok\.com)"
            ),
            self._handle_route,
        )

        stage = "navigate"
        try:
            logger.info(
                "Navigating to Midasbuy portal for player_id=%s via route=%s",
                player_id,
                route_name,
            )
            await page.goto(
                self.settings.TARGET_URL,
                wait_until="commit",
                timeout=self.settings.NAVIGATION_TIMEOUT_MS,
            )

            try:
                initial_title = await page.title()
                if "access restricted" in initial_title.lower():
                    stage = "access_restricted"
                    raise LookupFailedError(
                        f"Midasbuy returned 'Access Restricted' via {route_name}.",
                        retryable=True,
                    )
            except LookupFailedError:
                raise
            except Exception:
                pass

            stage = "wait_entry_trigger"
            logger.info("Stage=%s via route=%s", stage, route_name)
            await page.wait_for_selector(
                self.PLAYER_ENTRY_TRIGGER,
                state="visible",
                timeout=self.settings.NAVIGATION_TIMEOUT_MS,
            )

            stage = "click_entry_trigger"
            logger.info("Stage=%s via route=%s", stage, route_name)
            await self._click_entry_with_overlay_retry(page)

            stage = "wait_iframe_input"
            logger.info("Stage=%s via route=%s", stage, route_name)
            sdk_frame = page.frame_locator(self.SDK_IFRAME_SELECTOR)
            id_input = sdk_frame.locator(self.SDK_INPUT_SELECTOR).first
            await id_input.wait_for(
                state="visible",
                timeout=self.settings.SELECTOR_TIMEOUT_MS,
            )
            await id_input.fill("")
            await id_input.type(player_id, delay=25)

            stage = "click_ok"
            logger.info("Stage=%s via route=%s", stage, route_name)
            ok_button = sdk_frame.get_by_text("OK", exact=True).first
            await ok_button.click()

            stage = "wait_dom_result"
            logger.info("Stage=%s via route=%s", stage, route_name)
            nickname_task = asyncio.create_task(
                page.wait_for_selector(
                    self.NICKNAME_SELECTOR,
                    state="visible",
                    timeout=self.settings.SELECTOR_TIMEOUT_MS,
                )
            )
            error_locator = sdk_frame.locator(
                "text=/Invalid Game ID|Invalid|failed|error|567/i"
            ).first
            error_task = asyncio.create_task(
                error_locator.wait_for(
                    state="visible",
                    timeout=self.settings.SELECTOR_TIMEOUT_MS,
                )
            )

            done, pending = await asyncio.wait(
                {nickname_task, error_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in pending:
                task.cancel()

            completed = next(iter(done))
            if completed is error_task:
                completed.result()
                stage = "sdk_error_response"
                err_text = (await error_locator.inner_text()).strip()
                raise LookupFailedError(err_text or "Invalid Game ID", retryable=False)

            completed.result()
            nickname = (
                await page.locator(self.NICKNAME_SELECTOR).first.inner_text()
            ).strip()

            if not nickname:
                stage = "empty_nickname"
                raise LookupFailedError(
                    "Nickname element rendered empty after confirmation.",
                    retryable=False,
                )

            await self._persist_storage_state(context)
            return nickname

        except LookupFailedError:
            await self._capture_debug_screenshot(page, stage)
            raise
        except PlaywrightTimeoutError as exc:
            await self._capture_debug_screenshot(page, stage)
            page_title = ""
            try:
                page_title = await page.title()
            except Exception:
                pass
            logger.warning(
                "Timeout on route=%s stage=%s title=%r url=%s",
                route_name,
                stage,
                page_title,
                page.url,
            )
            is_retryable = stage in ("navigate", "wait_entry_trigger")
            raise LookupFailedError(
                f"Timed out at stage '{stage}' via {route_name}"
                + (f" (page: {page_title})" if page_title else "."),
                retryable=is_retryable,
            ) from exc
        except PlaywrightError as exc:
            await self._capture_debug_screenshot(page, stage)
            err_msg = str(exc)
            is_network_err = any(
                token in err_msg
                for token in (
                    "ERR_PROXY",
                    "ERR_TUNNEL",
                    "ERR_CONNECTION",
                    "ERR_TIMED_OUT",
                    "ERR_NAME_NOT_RESOLVED",
                    "ERR_SOCKS",
                )
            )
            if is_network_err:
                raise LookupFailedError(
                    f"Network/proxy error via {route_name}: {err_msg.splitlines()[0]}",
                    retryable=True,
                ) from exc
            raise
        except Exception:
            await self._capture_debug_screenshot(page, stage)
            raise
        finally:
            try:
                await page.close()
            except Exception:
                pass
            try:
                await context.close()
            except Exception:
                pass
