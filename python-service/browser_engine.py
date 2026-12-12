import asyncio
import json
import logging
from pathlib import Path
from typing import Optional
from urllib.parse import unquote, urlparse

from playwright.async_api import (
    Browser,
    BrowserContext,
    Page,
    Playwright,
    Route,
    TimeoutError as PlaywrightTimeoutError,
    async_playwright,
)
from playwright_stealth import stealth_async

from config import Settings

logger = logging.getLogger(__name__)


class LookupFailedError(Exception):
    """Raised when player verification fails cleanly with an actionable reason."""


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

    async def start(self) -> None:
        """Launch Chromium once during FastAPI lifespan startup."""
        self._playwright = await async_playwright().start()

        launch_args = [
            "--disable-blink-features=AutomationControlled",
            "--no-sandbox",
            "--disable-dev-shm-usage",
            "--disable-infobars",
            "--disable-gpu",
            "--disable-extensions",
            "--disable-background-networking",
            "--disable-features=IsolateOrigins,site-per-process",
            f"--window-size={self.settings.VIEWPORT_WIDTH},{self.settings.VIEWPORT_HEIGHT}",
        ]

        proxy_config = None
        if self.settings.PROXY_SERVER:
            parsed = urlparse(self.settings.PROXY_SERVER.strip())
            if parsed.scheme and parsed.hostname:
                port_part = f":{parsed.port}" if parsed.port else ""
                proxy_config = {"server": f"{parsed.scheme}://{parsed.hostname}{port_part}"}
                username = self.settings.PROXY_USERNAME or (
                    unquote(parsed.username) if parsed.username else None
                )
                password = self.settings.PROXY_PASSWORD or (
                    unquote(parsed.password) if parsed.password else None
                )
                if username and password:
                    proxy_config["username"] = username
                    proxy_config["password"] = password
            else:
                proxy_config = {"server": self.settings.PROXY_SERVER.strip()}
                if self.settings.PROXY_USERNAME and self.settings.PROXY_PASSWORD:
                    proxy_config["username"] = self.settings.PROXY_USERNAME
                    proxy_config["password"] = self.settings.PROXY_PASSWORD

        self._browser = await self._playwright.chromium.launch(
            headless=self.settings.HEADLESS,
            channel=self.settings.CHROMIUM_CHANNEL,
            args=launch_args,
            proxy=proxy_config,
        )

        self.settings.STORAGE_STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
        logger.info("Playwright Chromium browser engine started.")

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

    async def _create_stealth_context(self) -> BrowserContext:
        if not self._browser:
            raise RuntimeError("Browser engine is not initialized.")

        storage_state = self._load_storage_state_arg()
        context = await self._browser.new_context(
            storage_state=storage_state,
            user_agent=self.settings.USER_AGENT,
            viewport={
                "width": self.settings.VIEWPORT_WIDTH,
                "height": self.settings.VIEWPORT_HEIGHT,
            },
            locale=self.settings.LOCALE,
            timezone_id=self.settings.TIMEZONE_ID,
            device_scale_factor=1,
            has_touch=False,
            is_mobile=False,
            extra_http_headers={
                "Accept-Language": "en-PK,en-US;q=0.9,en;q=0.8",
                "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
                "sec-ch-ua-mobile": "?0",
                "sec-ch-ua-platform": '"Windows"',
                "Upgrade-Insecure-Requests": "1",
            },
        )

        await context.add_init_script(
            """
            Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            Object.defineProperty(navigator, 'languages', { get: () => ['en-PK', 'en-US', 'en'] });
            Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
            Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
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

    async def _dismiss_cookie_banner(self, page: Page) -> None:
        try:
            cookie_btn = page.locator(self.COOKIE_ACCEPT_SELECTOR).first
            await cookie_btn.wait_for(state="visible", timeout=3500)
            await cookie_btn.click()
            await page.locator('[class*="MidasbuyUI-pop_bg_"]').first.wait_for(
                state="hidden", timeout=4000
            )
        except PlaywrightTimeoutError:
            pass
        except Exception:
            pass

        promo_close = page.locator(
            '[data-component-id="pat_face_pop"] [aria-label="Close"], [class*="MidasbuyUI-close_btn_"]:visible'
        ).first
        try:
            await promo_close.wait_for(state="visible", timeout=2500)
            await promo_close.click()
            await page.locator('[class*="MidasbuyUI-pop_bg_"]').first.wait_for(
                state="hidden", timeout=3000
            )
        except PlaywrightTimeoutError:
            pass
        except Exception:
            pass

    async def _handle_route(self, route: Route) -> None:
        url = route.request.url.lower()
        if any(domain in url for domain in self.BLOCKED_TRACKER_DOMAINS):
            await route.abort()
            return
        if route.request.resource_type in ("image", "media", "font"):
            await route.abort()
            return
        await route.continue_()

    async def lookup_player_nickname(self, player_id: str) -> str:
        """
        Execute the live Midasbuy user flow:
        1. Navigate to target URL and wait for player entry trigger
        2. Dismiss cookie banner if shown, then click Enter Player ID
        3. Locate visible input inside common-sdk?id=playerid_enter iframe
        4. Fill player_id and click OK
        5. Dynamically race MidasbuyUI-name_ DOM appearance vs invalid ID error
        6. Persist cookies & localStorage
        """
        async with self._semaphore:
            context = await self._create_stealth_context()
            page = await context.new_page()
            page.set_default_timeout(self.settings.SELECTOR_TIMEOUT_MS)
            page.set_default_navigation_timeout(self.settings.NAVIGATION_TIMEOUT_MS)

            await stealth_async(page)
            await page.route("**/*", self._handle_route)

            stage = "navigate"
            try:
                logger.info("Navigating to Midasbuy portal for player_id=%s", player_id)
                await page.goto(
                    self.settings.TARGET_URL,
                    wait_until="commit",
                    timeout=self.settings.NAVIGATION_TIMEOUT_MS,
                )

                try:
                    initial_title = await page.title()
                    if "access restricted" in initial_title.lower():
                        raise LookupFailedError(
                            "Midasbuy returned 'Access Restricted' for this server IP. "
                            "Configure PROXY_SERVER (residential/PK proxy) in environment variables."
                        )
                except LookupFailedError:
                    raise
                except Exception:
                    pass

                stage = "wait_entry_trigger"
                await page.wait_for_selector(
                    self.PLAYER_ENTRY_TRIGGER,
                    state="visible",
                    timeout=self.settings.NAVIGATION_TIMEOUT_MS,
                )
                await self._dismiss_cookie_banner(page)

                stage = "click_entry_trigger"
                await page.locator(self.PLAYER_ENTRY_TRIGGER).first.click()

                stage = "wait_iframe_input"
                sdk_frame = page.frame_locator(self.SDK_IFRAME_SELECTOR)
                id_input = sdk_frame.locator(self.SDK_INPUT_SELECTOR).first
                await id_input.wait_for(
                    state="visible",
                    timeout=self.settings.SELECTOR_TIMEOUT_MS,
                )
                await id_input.fill("")
                await id_input.type(player_id, delay=25)

                stage = "click_ok"
                ok_button = sdk_frame.get_by_text("OK", exact=True).first
                await ok_button.click()

                stage = "wait_dom_result"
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
                    err_text = (await error_locator.inner_text()).strip()
                    raise LookupFailedError(err_text or "Invalid Game ID")

                completed.result()
                nickname = (
                    await page.locator(self.NICKNAME_SELECTOR).first.inner_text()
                ).strip()

                if not nickname:
                    raise LookupFailedError(
                        "Nickname element rendered empty after confirmation."
                    )

                await self._persist_storage_state(context)
                return nickname

            except LookupFailedError:
                raise
            except PlaywrightTimeoutError as exc:
                page_title = ""
                try:
                    page_title = await page.title()
                except Exception:
                    pass
                logger.warning(
                    "Timeout at stage=%s title=%r url=%s",
                    stage,
                    page_title,
                    page.url,
                )
                raise LookupFailedError(
                    f"Timed out at stage '{stage}' waiting for Midasbuy DOM response"
                    + (f" (page: {page_title})" if page_title else ".")
                ) from exc
            finally:
                await page.close()
                await context.close()
