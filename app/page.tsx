'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PrismEngine } from './engine';

type Screen = 'home' | 'lobby' | 'game' | 'result';
type Status = 'waiting' | 'playing' | 'finished';

interface RoomView {
  code: string;
  seed: number;
  status: Status;
  round: number;
  capacity: number;
  startedAt: number | null;
  endsAt: number | null;
}
interface PlayerView {
  id: string;
  name: string;
  score: number;
  finished: boolean;
  online: boolean;
}
interface Session {
  code: string;
  playerId: string;
  token: string;
}
interface StatePayload {
  serverNow: number;
  room: RoomView;
  players: PlayerView[];
  me: PlayerView | null;
}

const SESSION_KEY = 'prism-duel-session';

export default function Home() {
  const [screen, setScreen] = useState<Screen>('home');
  const [name, setName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [players, setPlayers] = useState<PlayerView[]>([]);
  const [offset, setOffset] = useState(0);
  const [clock, setClock] = useState({ startsIn: 0, endsIn: 90_000 });
  const [combo, setCombo] = useState<{ text: string; n: number }>({ text: '', n: 0 });
  const [sound, setSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PrismEngine | null>(null);
  const scoreRef = useRef(0);
  const lastPost = useRef(0);
  const sessionRef = useRef<Session | null>(null);
  const screenRef = useRef<Screen>('home');
  const roomRef = useRef<RoomView | null>(null);
  const startedSeed = useRef<number | null>(null);
  const clockRef = useRef(clock);

  sessionRef.current = session;
  screenRef.current = screen;
  roomRef.current = room;
  clockRef.current = clock;

  /* ---------- engine ---------- */
  const flashCombo = useCallback((n: number) => {
    setCombo({ text: n >= 4 ? `MEGA x${n}` : `x${n}`, n: Date.now() });
  }, []);

  const postScore = useCallback(async (value: number) => {
    const s = sessionRef.current;
    if (!s) return;
    if (Date.now() - lastPost.current < 450) return;
    lastPost.current = Date.now();
    try {
      await fetch(`/api/rooms/${s.code}/score`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: s.playerId, token: s.token, score: value })
      });
    } catch {
      /* the next poll will reconcile */
    }
  }, []);

  useEffect(() => {
    if (!canvasRef.current || engineRef.current) return;
    engineRef.current = new PrismEngine(canvasRef.current, {
      onScore: (total) => {
        scoreRef.current = total;
        void postScore(total);
      },
      onCombo: flashCombo
    });
    const onResize = () => engineRef.current?.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      engineRef.current?.destroy();
      engineRef.current = null;
    };
  }, [flashCombo, postScore]);

  useEffect(() => {
    engineRef.current?.setSound(sound);
  }, [sound]);

  /* ---------- session helpers ---------- */
  const saveSession = useCallback((next: Session | null) => {
    setSession(next);
    sessionRef.current = next;
    try {
      if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
      else sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* storage can be blocked; the session still works in memory */
    }
  }, []);

  const applyState = useCallback((data: StatePayload) => {
    setRoom(data.room);
    roomRef.current = data.room;
    setPlayers(data.players);
    setOffset(data.serverNow - Date.now());
    setLive(true);

    if (data.room.status === 'playing' && startedSeed.current !== data.room.seed) {
      startedSeed.current = data.room.seed;
      scoreRef.current = 0;
      setScreen('game');
      screenRef.current = 'game';
      engineRef.current?.resize();
      engineRef.current?.start(data.room.seed);
      engineRef.current?.setEnabled(false);
    }
    if (data.room.status === 'finished' && screenRef.current !== 'result') {
      engineRef.current?.stop();
      setScreen('result');
      screenRef.current = 'result';
    }
    if (data.room.status === 'waiting') {
      if (screenRef.current !== 'lobby' && screenRef.current !== 'game') {
        setScreen('lobby');
        screenRef.current = 'lobby';
      }
    }
  }, []);

  /* ---------- polling ---------- */
  useEffect(() => {
    if (!session) return;
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch(
          `/api/rooms/${session.code}?pid=${encodeURIComponent(session.playerId)}&token=${encodeURIComponent(session.token)}`,
          { cache: 'no-store' }
        );
        if (!alive) return;
        if (res.status === 401 || res.status === 404) {
          saveSession(null);
          setScreen('home');
          screenRef.current = 'home';
          setNote('That room has expired. Start a new one.');
          return;
        }
        if (!res.ok) return;
        applyState((await res.json()) as StatePayload);
      } catch {
        if (alive) setLive(false);
      }
    };
    void tick();
    const id = window.setInterval(tick, 900);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [session, applyState, saveSession]);

  /* ---------- clock ---------- */
  useEffect(() => {
    if (!room || room.status !== 'playing') return;
    const id = window.setInterval(() => {
      const now = Date.now() + offset;
      const startsIn = room.startedAt ? room.startedAt - now : 0;
      const endsIn = room.endsAt ? room.endsAt - now : 0;
      setClock({ startsIn, endsIn });
      engineRef.current?.setEnabled(startsIn <= 0 && endsIn > 0);
      if (endsIn <= 0) engineRef.current?.stop();
    }, 150);
    return () => window.clearInterval(id);
  }, [room, offset]);

  /* ---------- restore ---------- */
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Session;
        if (parsed?.code && parsed.playerId && parsed.token) setSession(parsed);
      }
    } catch {
      /* ignore */
    }
  }, []);

  /* ---------- actions ---------- */
  const createRoom = async () => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create a room');
      saveSession({ code: data.room.code, playerId: data.playerId, token: data.token });
      startedSeed.current = null;
      applyState(data as StatePayload);
      setScreen('lobby');
      screenRef.current = 'lobby';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create a room');
    } finally {
      setBusy(false);
    }
  };

  const joinRoom = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (code.length !== 4) {
      setError('Room codes are four characters.');
      return;
    }
    setBusy(true);
    setError('');
    setNote('');
    try {
      const res = await fetch(`/api/rooms/${code}/join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not join that room');
      saveSession({ code: data.room.code, playerId: data.playerId, token: data.token });
      startedSeed.current = null;
      applyState(data as StatePayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join that room');
    } finally {
      setBusy(false);
    }
  };

  const leave = () => {
    saveSession(null);
    startedSeed.current = null;
    engineRef.current?.stop();
    setRoom(null);
    setPlayers([]);
    setScreen('home');
    screenRef.current = 'home';
    setNote('');
  };

  const rematch = async () => {
    const s = sessionRef.current;
    if (!s) return;
    setNote('Waiting for the other players…');
    try {
      const res = await fetch(`/api/rooms/${s.code}/rematch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: s.playerId, token: s.token })
      });
      if (res.ok) {
        const data = (await res.json()) as StatePayload;
        startedSeed.current = null;
        applyState(data);
      }
    } catch {
      setNote('Could not reach the server, try again.');
    }
  };

  const share = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.code}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Prism Duel', text: 'Play Prism Duel with me: same board, ninety seconds, highest score wins.', url });
      else await navigator.clipboard.writeText(url);
      setNote('Invite ready to send.');
    } catch {
      setNote('Copy failed, long-press the code instead.');
    }
  };

  /* ---------- derived ---------- */
  const me = session ? players.find((p) => p.id === session.playerId) ?? null : null;
  const others = players.filter((p) => p.id !== session?.playerId);
  const leader = players.reduce<PlayerView | null>((best, p) => (!best || p.score > best.score ? p : best), null);
  const countdown = Math.ceil(clock.startsIn / 1000);
  const secondsLeft = Math.max(0, Math.ceil(clock.endsIn / 1000));
  const bestOther = others.reduce((best, p) => Math.max(best, p.score), 0);

  let resultTitle = 'Time';
  let resultClass = 'draw';
  if (room?.status === 'finished') {
    const mine = me?.score ?? 0;
    if (mine > bestOther) {
      resultTitle = 'You win';
      resultClass = 'win';
    } else if (mine < bestOther) {
      resultTitle = 'You lose';
      resultClass = 'lose';
    } else {
      resultTitle = 'Dead heat';
    }
  }

  return (
    <div id="app">
      <section className="screen" style={{ display: screen === 'home' ? 'flex' : 'none' }}>
        <div className="logo">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <defs>
              <linearGradient id="lg1" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#ff3b6b" />
                <stop offset=".5" stopColor="#ffb703" />
                <stop offset="1" stopColor="#2ee6a8" />
              </linearGradient>
            </defs>
            <path d="M50 6 88 50 50 94 12 50Z" fill="url(#lg1)" />
            <circle cx="50" cy="50" r="14" fill="#07080f" opacity=".85" />
            <circle cx="50" cy="50" r="7" fill="#fff" opacity=".9" />
          </svg>
          <h1>Prism Duel</h1>
        </div>
        <p className="tag">The same board, ninety seconds, highest score wins. Rooms live in a real database, so both phones see the same round.</p>
        <div className="field name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 16))}
            placeholder="Your name"
            aria-label="Your name"
          />
        </div>
        <button className="btn primary" onClick={createRoom} disabled={busy}>
          {busy ? 'Working…' : 'Play with a friend'}
        </button>
        <div className="field">
          <input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4))}
            placeholder="Room code"
            aria-label="Room code"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void joinRoom(joinCode);
            }}
          />
          <button className="btn ghost" onClick={() => void joinRoom(joinCode)} disabled={busy}>
            Join
          </button>
        </div>
        <div className={`status ${error ? 'err' : ''}`}>{error || note}</div>
        <div className="htp">
          <div>
            <b>Swap</b>drag or tap two neighbours
          </div>
          <div>
            <b>Match 3+</b>a line of three clears
          </div>
          <div>
            <b>Cascade</b>chain for multipliers
          </div>
        </div>
        <p className="foot">
          Original game and art. <a href="/admin">Admin</a>
        </p>
      </section>

      <section className="screen" style={{ display: screen === 'lobby' ? 'flex' : 'none' }}>
        <p className="tag" style={{ maxWidth: 340 }}>
          Send this code to your friend. The round starts by itself the moment they join.
        </p>
        <div className="card">
          <h2>Room code</h2>
          <div className="code">{room?.code ?? '····'}</div>
        </div>
        <div className="row">
          <button className="btn primary" onClick={share}>
            Send the invite
          </button>
        </div>
        <div className="status">
          {players.length < 2
            ? 'Waiting for your friend to join…'
            : `${players.length} players in the room.`}
        </div>
        <div className="board-list">
          {players.map((p) => (
            <div className={`pl ${p.id === session?.playerId ? 'self' : ''}`} key={p.id}>
              <span>
                <i className={`dot ${p.online ? '' : 'off'}`} />
                {p.name}
                {p.id === session?.playerId ? ' (you)' : ''}
              </span>
              <b>{p.online ? 'ready' : 'away'}</b>
            </div>
          ))}
        </div>
        <button className="btn ghost" onClick={leave}>
          Back
        </button>
      </section>

      <section className="screen" style={{ display: screen === 'game' ? 'flex' : 'none' }}>
        <div className="hud">
          <div className="pill you">
            <div className="lbl">You</div>
            <div className="val">{me?.score ?? 0}</div>
          </div>
          <div className={`pill time ${secondsLeft <= 10 ? 'low' : ''}`}>
            <div className="lbl">Time</div>
            <div className="val">{secondsLeft}</div>
          </div>
          <div className="pill them">
            <div className="lbl">{others.length > 1 ? 'Leader' : 'Opponent'}</div>
            <div className="val">{leader?.score ?? 0}</div>
          </div>
        </div>
        <div className="bars">
          <i className="you" style={{ flexGrow: Math.max(1, me?.score ?? 0) }} />
          <i className="them" style={{ flexGrow: Math.max(1, leader?.score ?? 0) }} />
        </div>
        <div className="boardWrap">
          <canvas ref={canvasRef} />
          {combo.text ? (
            <div className="combo show" key={combo.n}>
              {combo.text}
            </div>
          ) : null}
          {countdown > 0 ? (
            <div className="count show" key={`c${countdown}`}>
              {countdown}
            </div>
          ) : null}
        </div>
        <div className="hint">
          {live ? 'Both boards are identical. Swap two neighbours to line up three or more.' : 'Reconnecting to the server…'}
        </div>
        <div className="board-list">
          {[...players]
            .sort((a, b) => b.score - a.score)
            .map((p) => (
              <div className={`pl ${p.id === session?.playerId ? 'self' : ''}`} key={p.id}>
                <span>
                  <i className={`dot ${p.online ? '' : 'off'}`} />
                  {p.name}
                  {p.id === session?.playerId ? ' (you)' : ''}
                </span>
                <b>{p.score}</b>
              </div>
            ))}
        </div>
      </section>

      <section className="screen" style={{ display: screen === 'result' ? 'flex' : 'none' }}>
        <h2 className={`result-title ${resultClass}`}>{resultTitle}</h2>
        <div className="board-list">
          {[...players]
            .sort((a, b) => b.score - a.score)
            .map((p, i) => (
              <div className={`pl ${p.id === session?.playerId ? 'self' : ''}`} key={p.id}>
                <span>
                  {i + 1}. {p.name}
                  {p.id === session?.playerId ? ' (you)' : ''}
                </span>
                <b>{p.score}</b>
              </div>
            ))}
        </div>
        <div className="status">{note}</div>
        <button className="btn primary" onClick={() => void rematch()}>
          Play again
        </button>
        <button className="btn ghost" onClick={leave}>
          Home
        </button>
      </section>
    </div>
  );
}
