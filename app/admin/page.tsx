'use client';

import { useCallback, useEffect, useState } from 'react';

interface Overview {
  stats: { roomsTotal: number; activeRooms: number; playersOnline: number; roundsTotal: number };
  rooms: { code: string; status: string; round: number; players: number; createdAt: number }[];
  rounds: { room: string; round: number; winner: string | null; results: { name: string; score: number }[]; endedAt: number }[];
  audit: { at: number; actor: string; action: string; detail: Record<string, unknown> }[];
}

const when = (ms: number) => new Date(ms).toLocaleString();

export default function Admin() {
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.status === 401) {
        setAuthed(false);
        setData(null);
        return;
      }
      if (res.ok) {
        setData((await res.json()) as Overview);
        setAuthed(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!authed) return;
    const id = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(id);
  }, [authed, load]);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password })
    });
    if (res.ok) {
      setPassword('');
      await load();
    } else {
      const body = await res.json().catch(() => ({}));
      setError(body.error || 'Sign in failed');
    }
  };

  const signOut = async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    setAuthed(false);
    setData(null);
  };

  if (!authed) {
    return (
      <div id="app">
        <section className="screen">
          <h1 style={{ fontSize: 30 }}>Prism Duel admin</h1>
          <p className="tag">Server-checked sign in. The session is an HttpOnly, SameSite cookie signed on the server.</p>
          <form className="field name" onSubmit={signIn} style={{ flexDirection: 'column', alignItems: 'stretch', padding: 14 }}>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Admin password"
              autoComplete="current-password"
              aria-label="Admin password"
            />
            <button className="btn primary" type="submit" style={{ marginTop: 10 }}>
              Sign in
            </button>
          </form>
          <div className="status err">{error}</div>
          <p className="foot">
            <a href="/">Back to the game</a>
          </p>
        </section>
      </div>
    );
  }

  const stats = data?.stats;

  return (
    <div id="app" style={{ justifyContent: 'flex-start', overflowY: 'auto', paddingTop: 24, paddingBottom: 40 }}>
      <div style={{ width: '100%', maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <h1 style={{ fontSize: 26 }}>Prism Duel admin</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn ghost" style={{ width: 'auto', padding: '9px 14px', fontSize: 13 }} onClick={() => void load()}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="btn ghost" style={{ width: 'auto', padding: '9px 14px', fontSize: 13 }} onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 10 }}>
          {[
            ['Rooms', stats?.roomsTotal ?? 0],
            ['Live rounds', stats?.activeRooms ?? 0],
            ['Players online', stats?.playersOnline ?? 0],
            ['Rounds played', stats?.roundsTotal ?? 0]
          ].map(([label, value]) => (
            <div className="card" key={String(label)} style={{ padding: 14 }}>
              <div className="lbl" style={{ fontSize: 10, letterSpacing: '.14em', textTransform: 'uppercase', color: '#7c86a8', fontWeight: 700 }}>
                {label}
              </div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{value}</div>
            </div>
          ))}
        </div>

        <div className="card" style={{ maxWidth: 'none' }}>
          <h2>Recent rooms</h2>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ color: '#7c86a8', textAlign: 'left' }}>
                <th style={{ padding: '6px 4px' }}>Code</th>
                <th style={{ padding: '6px 4px' }}>Status</th>
                <th style={{ padding: '6px 4px' }}>Round</th>
                <th style={{ padding: '6px 4px' }}>Players</th>
                <th style={{ padding: '6px 4px' }}>Created</th>
              </tr>
            </thead>
            <tbody>
              {(data?.rooms ?? []).map((r) => (
                <tr key={r.code} style={{ borderTop: '1px solid rgba(255,255,255,.07)' }}>
                  <td style={{ padding: '7px 4px', fontFamily: 'ui-monospace,monospace', fontWeight: 700 }}>{r.code}</td>
                  <td style={{ padding: '7px 4px', color: r.status === 'playing' ? '#2ee6a8' : r.status === 'finished' ? '#ff8fa8' : '#8d95b5' }}>{r.status}</td>
                  <td style={{ padding: '7px 4px' }}>{r.round}</td>
                  <td style={{ padding: '7px 4px' }}>{r.players}</td>
                  <td style={{ padding: '7px 4px', color: '#8d95b5' }}>{when(r.createdAt)}</td>
                </tr>
              ))}
              {!data?.rooms.length ? (
                <tr>
                  <td colSpan={5} style={{ padding: 10, color: '#8d95b5' }}>
                    No rooms yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="card" style={{ maxWidth: 'none' }}>
          <h2>Recent rounds</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(data?.rounds ?? []).map((r, i) => (
              <div key={`${r.room}-${r.round}-${i}`} style={{ fontSize: 13, color: '#aab2cf' }}>
                <b style={{ color: '#e9ecf7' }}>{r.room}</b> round {r.round} · winner {r.winner ?? 'draw'} ·{' '}
                {r.results.map((p) => `${p.name} ${p.score}`).join(' · ')}{' '}
                <span style={{ color: '#5d6685' }}>{when(r.endedAt)}</span>
              </div>
            ))}
            {!data?.rounds.length ? <div style={{ fontSize: 13, color: '#8d95b5' }}>No finished rounds yet.</div> : null}
          </div>
        </div>

        <div className="card" style={{ maxWidth: 'none' }}>
          <h2>Audit trail</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: '#8d95b5', maxHeight: 320, overflowY: 'auto' }}>
            {(data?.audit ?? []).map((a, i) => (
              <div key={`${a.at}-${i}`}>
                <span style={{ color: '#5d6685' }}>{when(a.at)}</span> · <b style={{ color: '#aab2cf' }}>{a.action}</b> · {a.actor}{' '}
                {Object.keys(a.detail).length ? <span style={{ color: '#5d6685' }}>{JSON.stringify(a.detail)}</span> : null}
              </div>
            ))}
            {!data?.audit.length ? <div>Nothing logged yet.</div> : null}
          </div>
        </div>

        <p className="foot">
          <a href="/">Back to the game</a>
        </p>
      </div>
    </div>
  );
}
