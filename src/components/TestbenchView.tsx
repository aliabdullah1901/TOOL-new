import {useState} from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Play,
  RotateCcw,
  Server,
  Trash2,
} from 'lucide-react';
import type {
  GetVariant,
  HistoryEntry,
  HttpMethod,
  LookupResponse,
  TargetMode,
} from '../types';

interface TestbenchViewProps {
  mode: TargetMode;
  onModeChange: (mode: TargetMode) => void;
  remoteUrl: string;
  onRemoteUrlChange: (url: string) => void;
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  method: HttpMethod;
  onMethodChange: (method: HttpMethod) => void;
  getVariant: GetVariant;
  onGetVariantChange: (variant: GetVariant) => void;
  playerId: string;
  onPlayerIdChange: (id: string) => void;
  isLoading: boolean;
  onRunLookup: (overrideId?: string) => void;
  lastResult: LookupResponse | null;
  history: HistoryEntry[];
  onClearHistory: () => void;
  onReplayEntry: (entry: HistoryEntry) => void;
}

const PRESET_IDS = [
  {id: '5123456789', label: 'Valid UID'},
  {id: '5987654321', label: 'Alt Valid UID'},
  {id: '9999999999', label: 'Not Found Case'},
  {id: 'abc12', label: 'Invalid Format'},
];

export function TestbenchView({
  mode,
  onModeChange,
  remoteUrl,
  onRemoteUrlChange,
  apiKey,
  onApiKeyChange,
  method,
  onMethodChange,
  getVariant,
  onGetVariantChange,
  playerId,
  onPlayerIdChange,
  isLoading,
  onRunLookup,
  lastResult,
  history,
  onClearHistory,
  onReplayEntry,
}: TestbenchViewProps) {
  const [copiedJson, setCopiedJson] = useState(false);
  const [healthStatus, setHealthStatus] = useState<{
    checked: boolean;
    ok: boolean;
    text: string;
  } | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const resolvedEndpoint =
    method === 'POST'
      ? '/api/v1/player/lookup'
      : getVariant === 'query'
        ? `/api/v1/player?player_id=${playerId || '{player_id}'}`
        : `/api/v1/player/${playerId || '{player_id}'}`;

  async function handleCopyJson() {
    if (!lastResult) return;
    await navigator.clipboard.writeText(JSON.stringify(lastResult.payload, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  }

  async function handleCheckHealth() {
    if (!remoteUrl.trim()) return;
    setCheckingHealth(true);
    try {
      const res = await fetch(
        `/api/remote-health?remote_url=${encodeURIComponent(remoteUrl.trim())}`
      );
      const data = await res.json();
      if (data.ok) {
        setHealthStatus({
          checked: true,
          ok: true,
          text: `Reachable (HTTP ${data.httpStatus} · ${data.latencyMs} ms)`,
        });
      } else {
        setHealthStatus({
          checked: true,
          ok: false,
          text: data.message || `Unreachable (HTTP ${data.httpStatus || 'Error'})`,
        });
      }
    } catch {
      setHealthStatus({
        checked: true,
        ok: false,
        text: 'Health check failed.',
      });
    } finally {
      setCheckingHealth(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Request Configuration Panel */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Request Builder</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Test FastAPI GET and POST contracts locally or against a live deployment.
              </p>
            </div>
          </div>

          {/* Execution Mode */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">Execution Target</label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => onModeChange('sandbox')}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'sandbox'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Contract Sandbox
              </button>
              <button
                type="button"
                onClick={() => onModeChange('remote')}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'remote'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Remote FastAPI
              </button>
            </div>
            <p className="text-xs text-slate-500">
              {mode === 'sandbox'
                ? 'Validates request schemas and simulates the Playwright DOM flow locally.'
                : 'Forwards real HTTP calls through the server proxy to your deployed Python FastAPI service.'}
            </p>
          </div>

          {/* Remote Server Config */}
          {mode === 'remote' && (
            <div className="space-y-3 pt-1 border-t border-slate-100">
              <div className="space-y-1.5">
                <label
                  htmlFor="remote-url-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  FastAPI Base URL
                </label>
                <div className="flex gap-2">
                  <input
                    id="remote-url-input"
                    type="url"
                    value={remoteUrl}
                    onChange={(e) => {
                      onRemoteUrlChange(e.target.value);
                      setHealthStatus(null);
                    }}
                    placeholder="https://your-fastapi-server.example.com"
                    className="flex-1 min-w-0 px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={handleCheckHealth}
                    disabled={!remoteUrl.trim() || checkingHealth}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                  >
                    <Server className="w-3.5 h-3.5" />
                    {checkingHealth ? 'Checking...' : 'Ping'}
                  </button>
                </div>
                {healthStatus && (
                  <p
                    className={`text-xs flex items-center gap-1.5 ${
                      healthStatus.ok ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {healthStatus.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{healthStatus.text}</span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="api-key-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  X-API-Key Header (optional)
                </label>
                <input
                  id="api-key-input"
                  type="password"
                  value={apiKey}
                  onChange={(e) => onApiKeyChange(e.target.value)}
                  placeholder="Matches API_KEY env var if configured"
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>
          )}

          {/* HTTP Method & Route */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-700">HTTP Method & Route</label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => onMethodChange('POST')}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  method === 'POST'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                POST JSON
              </button>
              <button
                type="button"
                onClick={() => onMethodChange('GET')}
                className={`px-3 py-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  method === 'GET'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                GET Request
              </button>
            </div>

            {method === 'GET' && (
              <div className="flex items-center gap-4 pt-1 text-xs text-slate-600">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="getVariant"
                    checked={getVariant === 'path'}
                    onChange={() => onGetVariantChange('path')}
                    className="accent-blue-600"
                  />
                  <span>Path parameter</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="getVariant"
                    checked={getVariant === 'query'}
                    onChange={() => onGetVariantChange('query')}
                    className="accent-blue-600"
                  />
                  <span>Query parameter</span>
                </label>
              </div>
            )}

            <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-md text-xs font-mono text-slate-700 truncate">
              <span className="font-semibold text-blue-700 mr-2">{method}</span>
              <span>{resolvedEndpoint}</span>
            </div>
          </div>

          {/* Player ID Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onRunLookup();
            }}
            className="space-y-3"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="player-id-input"
                className="block text-xs font-medium text-slate-700"
              >
                PUBG Mobile Player ID (UID)
              </label>
              <input
                id="player-id-input"
                type="text"
                value={playerId}
                onChange={(e) => onPlayerIdChange(e.target.value)}
                placeholder="e.g. 5123456789"
                className="w-full px-3 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PRESET_IDS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    onPlayerIdChange(preset.id);
                    onRunLookup(preset.id);
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 rounded transition-colors whitespace-nowrap shrink-0"
                >
                  {preset.label} ({preset.id})
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" />
              {isLoading ? 'Executing Lookup...' : 'Run Lookup'}
            </button>
          </form>
        </section>

        {/* Response & Workflow Trace Panel */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">JSON Response & DOM Trace</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Normalized FastAPI output and dynamic Playwright selector checkpoints.
              </p>
            </div>
            {lastResult && (
              <button
                type="button"
                onClick={handleCopyJson}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copiedJson ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedJson ? 'Copied' : 'Copy JSON'}
              </button>
            )}
          </div>

          {!lastResult && !isLoading && (
            <div className="py-12 text-center space-y-3 border border-dashed border-slate-200 rounded-md bg-slate-50">
              <p className="text-sm font-medium text-slate-700">No lookup executed yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Enter a numeric PUBG Mobile Player ID or select a preset case on the left to inspect
                the FastAPI response payload and Playwright execution steps.
              </p>
              <button
                type="button"
                onClick={() => onRunLookup()}
                className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Run Sample Lookup
              </button>
            </div>
          )}

          {isLoading && (
            <div className="space-y-4 animate-pulse">
              <div className="h-12 bg-slate-100 rounded-md" />
              <div className="h-28 bg-slate-100 rounded-md" />
              <div className="h-44 bg-slate-100 rounded-md" />
            </div>
          )}

          {lastResult && !isLoading && (
            <div className="space-y-5">
              {/* Summary Strip */}
              <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 bg-slate-50 border border-slate-200 rounded-md">
                <div className="flex items-center gap-2.5">
                  {lastResult.payload.status === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span
                    className={`text-sm font-semibold ${
                      lastResult.payload.status === 'success'
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {lastResult.payload.status === 'success'
                      ? `Resolved: ${lastResult.payload.nickname}`
                      : `Error: ${lastResult.payload.message}`}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-600 font-mono tabular-nums">
                  <span>HTTP {lastResult.httpStatus}</span>
                  <span aria-hidden="true">·</span>
                  <span>{lastResult.latencyMs} ms</span>
                  <span aria-hidden="true">·</span>
                  <span>{lastResult.mode === 'remote' ? 'Remote Live' : 'Sandbox'}</span>
                </div>
              </div>

              {/* Raw JSON Output */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Response Body</span>
                  <span className="font-mono">{lastResult.endpoint}</span>
                </div>
                <pre className="p-4 bg-slate-900 text-slate-100 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
                  {JSON.stringify(lastResult.payload, null, 2)}
                </pre>
              </div>

              {/* Dynamic Selector Workflow Table */}
              <div className="space-y-2">
                <h3 className="text-xs font-medium text-slate-700">
                  Playwright Stealth Execution Trace
                </h3>
                <div className="border border-slate-200 rounded-md overflow-hidden">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3 font-medium">Stage</th>
                        <th className="py-2.5 px-3 font-medium">Selector / Target</th>
                        <th className="py-2.5 px-3 font-medium">Outcome</th>
                        <th className="py-2.5 px-3 font-medium text-right">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lastResult.trace.map((step, index) => (
                        <tr key={`${step.step}-${index}`} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-medium text-slate-900">
                            <div>{step.step}</div>
                            <div className="text-slate-500 font-normal mt-0.5">{step.detail}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700 max-w-[200px] truncate">
                            {step.selector}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                step.status === 'passed' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {step.status === 'passed' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : (
                                <AlertCircle className="w-3.5 h-3.5" />
                              )}
                              {step.status === 'passed' ? 'Passed' : 'Failed'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {step.durationMs} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Request History Table */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Request History</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Recent test calls captured during this browser session.
            </p>
          </div>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 bg-slate-100 hover:bg-red-50 rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear History
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-md">
            Submitted API lookups will appear here for quick replay and latency comparison.
          </div>
        ) : (
          <div className="border border-slate-200 rounded-md overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-3 font-medium">Time</th>
                  <th className="py-2.5 px-3 font-medium">Method</th>
                  <th className="py-2.5 px-3 font-medium">Player ID</th>
                  <th className="py-2.5 px-3 font-medium">Outcome</th>
                  <th className="py-2.5 px-3 font-medium">Result</th>
                  <th className="py-2.5 px-3 font-medium text-right">HTTP</th>
                  <th className="py-2.5 px-3 font-medium text-right">Latency</th>
                  <th className="py-2.5 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50 h-10">
                    <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {entry.timestamp}
                    </td>
                    <td className="py-2 px-3 font-mono font-medium text-slate-700 whitespace-nowrap">
                      {entry.method} · {entry.mode === 'remote' ? 'Live' : 'Sandbox'}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-900 whitespace-nowrap">
                      {entry.playerId || '(empty)'}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          entry.payload.status === 'success' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {entry.payload.status === 'success' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5" />
                        )}
                        {entry.payload.status === 'success' ? 'Success' : 'Error'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-700 max-w-[260px] truncate">
                      {entry.payload.status === 'success'
                        ? entry.payload.nickname
                        : entry.payload.message}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
                      {entry.httpStatus}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {entry.latencyMs} ms
                    </td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onReplayEntry(entry)}
                        className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-medium"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Replay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
