Mariam899776
prism-duel
Type / to search
Repository navigation
Code
Issues
Pull requests
Agents
Actions
Projects
Wiki
Security and quality
Insights
Settings
Files
main
t
T
app
lib
.gitignore
README.md
index.html
loadtest.mjs
next.config.mjs
package.json
tsconfig.json
Breadcrumbs
prism-duel
/README.md
Latest commit
Mariam899776
Revise README with updated game details and links
954b110
 · 
History
History
File metadata and controls
Preview
Code
Blame
103 lines (78 loc) · 5.47 KB
Raw
Prism Duel

A two-player match-three duel that runs as a real full-stack application: Next.js on the front, a Node API layer, MongoDB for rooms and scores, and a password-protected admin console whose sessions are checked on the server.

Play: https://prism-duel-eight.vercel.app Admin: https://prism-duel-eight.vercel.app/admin

Original game, original piece art (drawn on a canvas, six shapes), original name. No commercial match-three assets, names or sounds anywhere.

What it does
Duel: a room code, a shared board, ninety seconds, highest score wins. Two to eight players can sit in one room; everyone races the same seeded board.
Server-authoritative rounds. The clock lives in the database. A round starts when the second player joins, and startedAt / endsAt come from the server, so a slow phone or a wrong device clock cannot buy extra time.
Cascades and combos. Three or more in a line clears, pieces fall, new ones drop in, and a chained clear multiplies the score (x2, x3, and up).
Live scoreboard. Each client polls room state once a second and renders the standings; scores are written through an authenticated endpoint.
Rematch. Both players tap again and the server rolls a fresh seed and round number.
Admin console at /admin: live counts, recent rooms, finished rounds and a full audit trail. Sign-in is a bcrypt-checked password and a signed, HttpOnly, SameSite cookie; every admin endpoint re-checks the session server-side.
Stack
Layer	Choice	Why
UI	React 19 + Next.js 15 App Router, TypeScript	Server rendering for the shell, one code path for the client game
Game rendering	Canvas 2D + requestAnimationFrame	Smooth cascades on phones without a rendering dependency
API	Next.js route handlers (Node runtime), TypeScript	Same deploy unit as the UI, still a normal server process
Data	MongoDB (official driver)	Rooms, players, rounds and audit records; atomic score updates
Auth	bcrypt + HMAC-signed session cookie (node:crypto)	No third-party session service, no secrets in the browser
Hosting	Vercel (free tier) + MongoDB Atlas (free tier)	Free, and the database is a managed cluster, not a file
Data model
rooms      { _id: code, seed, status: waiting|playing|finished, capacity, round,
             createdAt, startedAt, endsAt }
players    { _id: playerId, room, name, tokenHash, score, finished, rematch,
             joinedAt, lastSeen, lastScoreAt }
rounds     { _id, room, round, results[{name,score}], winner, endedAt }
audit      { _id, at, actor, action, detail }


Indexes: rooms.status, rooms.createdAt, players.room, players.lastSeen, rounds.room+round, rounds.endedAt, audit.at. Rooms older than 24 hours are swept on the next room creation, which keeps a free-tier cluster small.

API
Method	Path	Purpose
POST	/api/rooms	Create a room, returns playerId + token
POST	/api/rooms/:code/join	Join by code; starts the round when the second player arrives
GET	/api/rooms/:code?pid&token	Room state, players, server clock; also the heartbeat
POST	/api/rooms/:code/score	Push a score (rate-limited, clamped server-side)
POST	/api/rooms/:code/rematch	Vote for a new round; starts when everyone has voted
POST	/api/admin/login	Password check, sets the session cookie
POST	/api/admin/logout	Clears the session
GET	/api/admin/overview	Stats, rooms, rounds, audit trail (session required)
Server-side checks
Every room call carries a playerId and a secret token; only the SHA-256 hash of the token is stored, and a mismatch is a 401.
Scores can only move up, are capped by elapsed time (MAX_SCORE_PER_SECOND), and are rejected when they arrive faster than one update every 350 ms.
Names are stripped of control characters and capped at 16 characters.
Admin login is throttled per IP and every attempt, success or failure, lands in the audit trail.
Security headers (X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy) come from next.config.mjs.
Running it
npm install
export MONGODB_URI="mongodb://..."          # any MongoDB 6+ instance
export ADMIN_PASSWORD_HASH="$(node -e "console.log(require('bcryptjs').hashSync(process.argv[1],10))" 'your-password')"
export SESSION_SECRET="at-least-16-random-characters"
npm run dev                                  # http://localhost:3000

MONGODB_DB overrides the database name (default prism_duel).

Load test
BASE_URL=https://your-deployment.vercel.app node loadtest.mjs 40 12

It creates rooms of two, plays a burst of state polls and score pushes, and prints p50/p95/max latency per endpoint plus the error count. Run against the deployment, not locally, to see the real numbers.

Layout
app/
  layout.tsx            shell, metadata, security headers live in next.config.mjs
  page.tsx              the game: screens, polling, clock, scoreboard
  engine.ts             the match-three engine (board, cascades, canvas rendering)
  admin/page.tsx        admin console
  api/[[...path]]/route.ts   one router for every API endpoint
lib/
  db.ts                 Mongo client, collections, indexes, audit, cleanup
  auth.ts               bcrypt check, session signing, cookie helpers
  game.ts               shared constants, seeds, tokens, score clamping

Credits

Built for Mariam Shebl. Game design, art and code are original.
