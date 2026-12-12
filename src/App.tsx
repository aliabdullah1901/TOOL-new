import {useState} from 'react';

interface LookupResult {
  status: 'success' | 'error';
  nickname?: string;
  message?: string;
}

export default function App() {
  const [playerId, setPlayerId] = useState('');
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<LookupResult | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!playerId.trim() || loading) return;

    setLoading(true);
    setResponse(null);

    try {
      const res = await fetch('/api/lookup', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({player_id: playerId.trim()}),
      });
      const data: LookupResult = await res.json();
      setResponse(data);
    } catch (err) {
      setResponse({
        status: 'error',
        message: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-6">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <label
            htmlFor="player-id"
            className="block text-sm font-medium text-slate-800"
          >
            Player ID
          </label>
          <div className="flex gap-2">
            <input
              id="player-id"
              type="text"
              value={playerId}
              onChange={(e) => setPlayerId(e.target.value)}
              placeholder="Enter PUBG Mobile Player ID"
              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={loading || !playerId.trim()}
              className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? 'Running...' : 'Run'}
            </button>
          </div>
        </form>

        {response && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600">Response</div>
            <pre className="p-4 bg-slate-950 text-slate-100 rounded-md text-xs font-mono overflow-x-auto leading-relaxed">
              {JSON.stringify(response, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </main>
  );
}
