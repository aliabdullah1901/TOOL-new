import express from 'express';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LOCAL_BROWSERS_DIR = path.join(__dirname, '.ms-playwright');
if (fsSync.existsSync(LOCAL_BROWSERS_DIR) && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = LOCAL_BROWSERS_DIR;
}

const require = createRequire(import.meta.url);
let chromium: any;
try {
  ({chromium} = require('playwright-core'));
} catch {
  ({chromium} = require('/usr/local/share/bun-global/node_modules/playwright-core'));
}

const PORT = Number(process.env.PORT || 3000);
const PLAYER_ID_REGEX = /^\d{5,15}$/;
const AI_STUDIO_CHROMIUM =
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const STORAGE_STATE_PATH = path.join(__dirname, '.midasbuy_storage_state.json');
const DEBUG_DIR = path.join(__dirname, 'data', 'debug');
const LATEST_DEBUG_PNG = path.join(DEBUG_DIR, 'latest_error.png');

const TARGET_URL = 'https://www.midasbuy.com/midasbuy/pk/buy/pubgm';

let sharedBrowser: any = null;
let browserInitPromise: Promise<any> | null = null;
let lookupChain: Promise<void> = Promise.resolve();

async function getBrowser() {
  if (sharedBrowser && sharedBrowser.isConnected()) {
    return sharedBrowser;
  }
  if (!browserInitPromise) {
    const launchOptions: Record<string, any> = {
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        '--disable-infobars',
        '--disable-gpu',
        '--renderer-process-limit=1',
        '--disable-features=IsolateOrigins,site-per-process',
        '--window-size=1366,768',
      ],
    };
    if (fsSync.existsSync(AI_STUDIO_CHROMIUM)) {
      launchOptions.executablePath = AI_STUDIO_CHROMIUM;
    }

    browserInitPromise = chromium
      .launch(launchOptions)
      .then((b: any) => {
        sharedBrowser = b;
        browserInitPromise = null;
        return b;
      })
      .catch((err: unknown) => {
        browserInitPromise = null;
        throw err;
      });
  }
  return browserInitPromise;
}

async function loadStorageState(): Promise<any | undefined> {
  try {
    const raw = await fs.readFile(STORAGE_STATE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.origins)) {
      parsed.origins = parsed.origins.map((origin: any) => ({
        ...origin,
        localStorage: Array.isArray(origin.localStorage)
          ? origin.localStorage.filter(
              (item: {name: string}) =>
                !item.name.startsWith('loginrecord_') &&
                item.name !== 'PAGEDOO_USER' &&
                item.name !== '__RCPreOpenId__'
            )
          : [],
      }));
    }
    return parsed;
  } catch {
    return undefined;
  }
}

async function saveCleanStorageState(context: any): Promise<void> {
  try {
    const state = await context.storageState();
    if (Array.isArray(state?.origins)) {
      state.origins = state.origins.map((origin: any) => ({
        ...origin,
        localStorage: Array.isArray(origin.localStorage)
          ? origin.localStorage.filter(
              (item: {name: string}) =>
                !item.name.startsWith('loginrecord_') &&
                item.name !== 'PAGEDOO_USER' &&
                item.name !== '__RCPreOpenId__'
            )
          : [],
      }));
    }
    await fs.writeFile(STORAGE_STATE_PATH, JSON.stringify(state), 'utf-8');
  } catch {
    // non-fatal
  }
}

async function captureDebugScreenshot(page: any, stage: string): Promise<void> {
  if (!page) return;
  try {
    await fs.mkdir(DEBUG_DIR, {recursive: true});
    const safeStage = stage.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'error';
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const timestampedPath = path.join(DEBUG_DIR, `error_${ts}_${safeStage}.png`);
    const buf = await page
      .screenshot({fullPage: true, timeout: 6000})
      .catch(() => page.screenshot({fullPage: false, timeout: 4000}));
    await fs.writeFile(timestampedPath, buf);
    await fs.writeFile(LATEST_DEBUG_PNG, buf);
  } catch {
    // never mask the original lookup error
  }
}

function parseProxyEnv(): {server: string; username?: string; password?: string} | undefined {
  const raw = process.env.PROXY_SERVER?.trim();
  if (!raw) return undefined;
  try {
    const u = new URL(raw);
    const port = u.port ? `:${u.port}` : '';
    const cfg: {server: string; username?: string; password?: string} = {
      server: `${u.protocol}//${u.hostname}${port}`,
    };
    if (u.username && u.password) {
      cfg.username = decodeURIComponent(u.username);
      cfg.password = decodeURIComponent(u.password);
    }
    return cfg;
  } catch {
    return {server: raw};
  }
}

async function lookupLiveMidasbuy(
  playerId: string
): Promise<{httpStatus: number; payload: {status: 'success'; nickname: string} | {status: 'error'; message: string}}> {
  const cleaned = playerId.trim();
  if (!PLAYER_ID_REGEX.test(cleaned)) {
    return {
      httpStatus: 400,
      payload: {
        status: 'error',
        message: 'player_id must be a numeric PUBG Mobile UID between 5 and 15 digits.',
      },
    };
  }

  let context: any = null;
  let page: any = null;
  let stage = 'init';

  try {
    const browser = await getBrowser();
    const storageState = await loadStorageState();
    const proxy = parseProxyEnv();

    context = await browser.newContext({
      storageState,
      ...(proxy ? {proxy} : {}),
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      locale: 'en-PK',
      timezoneId: 'Asia/Karachi',
      viewport: {width: 1366, height: 768},
      extraHTTPHeaders: {
        'Accept-Language': 'en-PK,en-US;q=0.9,en;q=0.8',
      },
    });

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', {get: () => undefined});
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-PK', 'en-US', 'en'],
      });
      Object.defineProperty(navigator, 'hardwareConcurrency', {get: () => 8});
    });

    page = await context.newPage();
    await page.route(
      '**/*.{png,jpg,jpeg,gif,webp,woff,woff2,ttf,mp4,webm}',
      (route: any) => route.abort()
    );
    await page.route(
      /(\/act\/pagedoo\/|\/payment-sdk|\/balance-verify|\/compliance-sdk|aegis\.min\.js|galileotelemetry)/,
      (route: any) => route.abort()
    );

    stage = 'navigate';
    await page.goto(TARGET_URL, {
      waitUntil: 'commit',
      timeout: 25000,
    });

    const initialTitle = await page.title().catch(() => '');
    if (initialTitle.toLowerCase().includes('access restricted')) {
      stage = 'access_restricted';
      await captureDebugScreenshot(page, stage);
      return {
        httpStatus: 422,
        payload: {
          status: 'error',
          message: "Midasbuy returned 'Access Restricted' for this server IP.",
        },
      };
    }

    stage = 'wait_entry_trigger';
    const entrySelector =
      '[data-id="player_id_entry_outside"], [class*="MidasbuyUI-user_tab_box_"]';
    await page.waitForSelector(entrySelector, {
      state: 'visible',
      timeout: 20000,
    });

    const overlaySelectors = [
      '[class*="close_button-"]:visible',
      '[data-component-id="pat_face_pop"] [aria-label="Close"]:visible',
      '[class*="MidasbuyUI-close_btn_"]:visible',
      '[aria-label="Close"]:visible',
      'text=Accept All Optional Cookies',
    ];
    const dismissOverlays = async () => {
      for (let i = 0; i < 5; i++) {
        let closedAny = false;
        for (const sel of overlaySelectors) {
          const loc = page.locator(sel).first();
          if (await loc.isVisible({timeout: 400}).catch(() => false)) {
            await loc.click({timeout: 1500}).catch(() => {});
            closedAny = true;
          }
        }
        for (const frame of page.frames()) {
          if (frame === page.mainFrame()) continue;
          const url = (frame.url() || '').toLowerCase();
          if (!url.includes('pagedoo') && !url.includes('/act/')) continue;
          try {
            const frameEl = await frame.frameElement();
            const box = await frameEl.boundingBox();
            if (!box || box.x < -50 || box.width <= 0 || box.height <= 0) continue;
            const closeBtn = frame
              .locator('[class*="close" i]:visible, [aria-label*="close" i]:visible')
              .first();
            if (await closeBtn.isVisible({timeout: 350}).catch(() => false)) {
              await closeBtn.click({timeout: 1500}).catch(() => {});
              closedAny = true;
            }
          } catch {
            // frame detached or hidden
          }
        }
        if (!closedAny) break;
      }
    };

    stage = 'click_entry_trigger';
    const entryTrigger = page.locator(entrySelector).first();
    let clicked = false;
    let lastClickErr: unknown = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      await dismissOverlays();
      if (attempt >= 2) {
        await page.keyboard.press('Escape').catch(() => {});
        await page
          .evaluate(() => {
            const promoSelectors = [
              '.activity-iframe-wrapper.pagedoo-pc.open',
              '[class*="MidasbuyUI-overlay_"]',
              '[class*="MidasbuyUI-pop_bg_"]',
              '[data-component-id="pat_face_pop"]',
              '[data-component-id="cookie"]',
            ];
            for (const sel of promoSelectors) {
              for (const el of document.querySelectorAll(sel)) {
                (el as HTMLElement).style.setProperty('display', 'none', 'important');
                (el as HTMLElement).style.setProperty('pointer-events', 'none', 'important');
              }
            }
          })
          .catch(() => {});
      }
      try {
        await entryTrigger.click({timeout: 2500});
        clicked = true;
        break;
      } catch (err) {
        lastClickErr = err;
        await page.waitForTimeout(350);
      }
    }
    if (!clicked) {
      throw lastClickErr instanceof Error
        ? lastClickErr
        : new Error('Failed to click Player ID entry trigger due to overlay.');
    }

    stage = 'wait_iframe_input';
    const sdkFrame = page.frameLocator('iframe[src*="playerid_enter"]');
    const idInput = sdkFrame.locator('input[placeholder*="Player ID" i], input:not([type="hidden"])').first();
    await idInput.waitFor({state: 'visible', timeout: 12000});
    await idInput.fill('');
    await idInput.type(cleaned, {delay: 25});

    stage = 'click_ok';
    await sdkFrame.getByText('OK', {exact: true}).first().click();

    stage = 'wait_dom_result';
    const nicknameLocator = page.locator('[class*="MidasbuyUI-name_"]').first();
    const errorLocator = sdkFrame
      .locator('text=/Invalid Game ID|Invalid|failed|error/i')
      .first();

    const outcome = await Promise.race([
      nicknameLocator
        .waitFor({state: 'visible', timeout: 15000})
        .then(() => 'success' as const),
      errorLocator
        .waitFor({state: 'visible', timeout: 15000})
        .then(() => 'error' as const),
    ]);

    if (outcome === 'error') {
      await captureDebugScreenshot(page, 'sdk_error_response');
      const errText = (await errorLocator.innerText().catch(() => '')).trim();
      return {
        httpStatus: 422,
        payload: {
          status: 'error',
          message: errText || 'Invalid Game ID',
        },
      };
    }

    const nickname = (await nicknameLocator.innerText()).trim();
    if (!nickname) {
      await captureDebugScreenshot(page, 'empty_nickname');
      return {
        httpStatus: 422,
        payload: {
          status: 'error',
          message: 'Player nickname rendered empty in DOM.',
        },
      };
    }

    await saveCleanStorageState(context);

    return {
      httpStatus: 200,
      payload: {
        status: 'success',
        nickname,
      },
    };
  } catch (err) {
    await captureDebugScreenshot(page, stage);
    const message =
      err instanceof Error ? err.message : 'Browser lookup failed.';
    return {
      httpStatus: 422,
      payload: {
        status: 'error',
        message,
      },
    };
  } finally {
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
  }
}

function enqueueLookup<T>(fn: () => Promise<T>): Promise<T> {
  const run = lookupChain.then(fn, fn);
  lookupChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function handleLookup(req: express.Request, res: express.Response) {
  const rawPlayerId =
    req.method === 'GET'
      ? String(req.query.player_id ?? '')
      : String((req.body as {player_id?: unknown})?.player_id ?? '');

  const result = await enqueueLookup(() => lookupLiveMidasbuy(rawPlayerId));
  res.status(result.httpStatus).json(result.payload);
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  app.get('/api/lookup', handleLookup);
  app.post('/api/lookup', handleLookup);
  app.get('/api/v1/player/:player_id', (req, res) => {
    req.query.player_id = req.params.player_id;
    return handleLookup(req, res);
  });
  app.post('/api/v1/player/lookup', handleLookup);
  app.get('/debug/latest.png', (_req, res) => {
    if (!fsSync.existsSync(LATEST_DEBUG_PNG)) {
      res.status(404).json({
        status: 'error',
        message: 'No error debug screenshot captured yet.',
      });
      return;
    }
    res.sendFile(LATEST_DEBUG_PNG);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Midasbuy Lookup Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
