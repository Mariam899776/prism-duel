#!/usr/bin/env node
/**
 * Prism Duel load test.
 *   BASE_URL=https://your-app.vercel.app node loadtest.mjs 20 10
 * Args: players (default 20), rounds of polling per player (default 10).
 * Creates rooms of two players, plays a short burst, then reports latency and error rates.
 */
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const PLAYERS = Number(process.argv[2] || 20);
const POLLS = Number(process.argv[3] || 10);

const latencies = [];
const errors = [];

async function timed(label, fn) {
  const started = Date.now();
  try {
    const out = await fn();
    latencies.push({ label, ms: Date.now() - started });
    return out;
  } catch (err) {
    errors.push(`${label}: ${err.message}`);
    latencies.push({ label, ms: Date.now() - started });
    return null;
  }
}

async function post(path, payload) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 120)}`);
  return JSON.parse(text);
}

async function get(path) {
  const res = await fetch(`${BASE}${path}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

async function main() {
  const started = Date.now();
  const rooms = Math.ceil(PLAYERS / 2);
  console.log(`Load test: ${PLAYERS} players across ${rooms} rooms against ${BASE}`);

  const roomPromises = [];
  for (let r = 0; r < rooms; r++) {
    roomPromises.push(
      (async () => {
        const host = await timed('create', () => post('/api/rooms', { name: `load-${r}-a` }));
        if (!host) return null;
        const guest = await timed('join', () =>
          post(`/api/rooms/${host.room.code}/join`, { name: `load-${r}-b` })
        );
        if (!guest) return null;
        return [host, guest];
      })()
    );
  }
  const created = (await Promise.all(roomPromises)).filter(Boolean).flat();
  console.log(`  rooms created: ${created.length / 2}`);

  const polls = [];
  for (const player of created) {
    polls.push(
      (async () => {
        for (let i = 0; i < POLLS; i++) {
          await timed('state', () =>
            get(`/api/rooms/${player.room.code}?pid=${player.playerId}&token=${player.token}`)
          );
          if (i % 2 === 0) {
            await timed('score', () =>
              post(`/api/rooms/${player.room.code}/score`, {
                playerId: player.playerId,
                token: player.token,
                score: 100 * (i + 1)
              })
            );
          }
        }
      })()
    );
  }
  await Promise.all(polls);

  const byLabel = new Map();
  for (const entry of latencies) {
    const bucket = byLabel.get(entry.label) || [];
    bucket.push(entry.ms);
    byLabel.set(entry.label, bucket);
  }
  const pct = (arr, p) => {
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  };

  console.log('\nLatency by call (ms):');
  for (const [label, arr] of byLabel) {
    console.log(
      `  ${label.padEnd(8)} n=${String(arr.length).padEnd(4)} p50=${pct(arr, 50)} p95=${pct(arr, 95)} max=${Math.max(...arr)}`
    );
  }
  console.log(`\nRequests: ${latencies.length}, errors: ${errors.length}, wall time: ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (errors.length) {
    console.log('First errors:');
    errors.slice(0, 5).forEach((e) => console.log(`  ${e}`));
  }
  process.exit(errors.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
