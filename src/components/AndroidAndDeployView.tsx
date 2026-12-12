import {useState} from 'react';
import {Check, Copy} from 'lucide-react';
import type {HttpMethod, PythonServiceFile} from '../types';

interface AndroidAndDeployViewProps {
  section: 'android' | 'deploy';
  remoteUrl: string;
  playerId: string;
  method: HttpMethod;
  apiKey: string;
  files: PythonServiceFile[];
}

export function AndroidAndDeployView({
  section,
  remoteUrl,
  playerId,
  method,
  apiKey,
  files,
}: AndroidAndDeployViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const base = (remoteUrl || 'https://your-fastapi-server.example.com').replace(/\/+$/, '');
  const sampleId = playerId || '5123456789';
  const authLine = apiKey ? ` \\\n  -H "X-API-Key: ${apiKey}"` : '';

  const curlSnippet =
    method === 'POST'
      ? `curl -X POST "${base}/api/v1/player/lookup" \\\n  -H "Content-Type: application/json"${authLine} \\\n  -d '{"player_id": "${sampleId}"}'`
      : `curl -X GET "${base}/api/v1/player/${sampleId}"${authLine}`;

  const kotlinFile = files.find((f) => f.path.endsWith('MidasbuyApiClient.kt'))?.content ?? '';

  async function copyText(id: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  if (section === 'android') {
    return (
      <div className="space-y-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                HTTP Request Example (cURL)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Generated from your current Request Builder inputs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText('curl', curlSnippet)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copiedId === 'curl' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedId === 'curl' ? 'Copied' : 'Copy cURL'}
            </button>
          </div>
          <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
            {curlSnippet}
          </pre>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Android Kotlin Client (Retrofit + OkHttp + Coroutines)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configured with a 35-second read timeout to accommodate dynamic Playwright DOM waits.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText('kotlin', kotlinFile)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copiedId === 'kotlin' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedId === 'kotlin' ? 'Copied' : 'Copy Kotlin'}
            </button>
          </div>
          <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto max-h-[460px] leading-relaxed">
            {kotlinFile}
          </pre>
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Status Code Reference</h2>
          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">HTTP Status</th>
                  <th className="py-2.5 px-3 font-medium">JSON Payload</th>
                  <th className="py-2.5 px-3 font-medium">Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-700 font-medium">
                    200
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-800">
                    {`{"status":"success","nickname":"Player_Name"}`}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">
                    DOM updated and player nickname extracted cleanly.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-amber-700 font-medium">
                    400
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-800">
                    {`{"status":"error","message":"player_id must be..."}`}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">
                    Input failed numeric 5–15 digit validation before browser launch.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-red-700 font-medium">
                    422
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-800">
                    {`{"status":"error","message":"reason"}`}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">
                    Midasbuy rejected UID or DOM lookup timed out dynamically.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  const dockerRunSnippet = `cd python-service
docker build -t midasbuy-lookup-api .
docker run -d -p 8000:8000 \\
  -e HEADLESS=true \\
  -e MAX_CONCURRENT_CONTEXTS=4 \\
  -e API_KEY="replace-with-strong-secret" \\
  -v $(pwd)/data:/app/data \\
  midasbuy-lookup-api`;

  const localRunSnippet = `cd python-service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
uvicorn main:app --host 0.0.0.0 --port 8000 --workers 1`;

  return (
    <div className="space-y-6">
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Architecture & Anti-Detection Summary
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 leading-relaxed">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Playwright Stealth & Fingerprinting
            </h3>
            <p>
              Applies <code className="font-mono text-slate-800">playwright-stealth</code> on every
              page alongside <code className="font-mono text-slate-800">--disable-blink-features=AutomationControlled</code>,
              custom init scripts masking <code className="font-mono text-slate-800">navigator.webdriver</code>,
              consistent <code className="font-mono text-slate-800">en-PK</code> /{' '}
              <code className="font-mono text-slate-800">Asia/Karachi</code> locale headers, and a
              1366x768 desktop profile.
            </p>
          </div>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-md space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Persistent Cookies & Concurrency Pool
            </h3>
            <p>
              A single Chromium process starts inside FastAPI&apos;s{' '}
              <code className="font-mono text-slate-800">lifespan</code> handler. Requests acquire
              an <code className="font-mono text-slate-800">asyncio.Semaphore</code> slot, open an
              isolated context seeded from{' '}
              <code className="font-mono text-slate-800">midasbuy_storage_state.json</code>, and
              persist updated cookies and <code className="font-mono text-slate-800">localStorage</code>{' '}
              after verification.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Docker Production Deployment</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Uses Microsoft&apos;s official Playwright Noble image with pre-bundled Chromium libs.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText('docker', dockerRunSnippet)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {copiedId === 'docker' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedId === 'docker' ? 'Copied' : 'Copy Commands'}
          </button>
        </div>
        <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
          {dockerRunSnippet}
        </pre>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Local Python Virtualenv Run</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Run with <code className="font-mono">--workers 1</code> so the shared Chromium pool
              remains synchronized across async requests.
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyText('local', localRunSnippet)}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {copiedId === 'local' ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {copiedId === 'local' ? 'Copied' : 'Copy Commands'}
          </button>
        </div>
        <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
          {localRunSnippet}
        </pre>
      </section>
    </div>
  );
}
