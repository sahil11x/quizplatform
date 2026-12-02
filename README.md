# QuizNova

Self-hosted real-time multiplayer quiz platform by **Sahil Bansod**. Players join with a 6-digit PIN from any device — no app, no account.

## Deploy with Docker

The Docker image is built locally from this repository:

```sh
git clone https://github.com/<your-github-username>/quiznova.git
cd quiznova
cp .env.example .env
# edit .env — set ADMIN_USERNAME, ADMIN_PASSWORD and JWT_SECRET (required)
docker compose up -d
```

- Player join: `http://your-server/play`
- Admin panel: `http://your-server/admin`

Once you publish an image to your own container registry, you can switch `docker-compose.yml` from `build: .` to `image: ghcr.io/<your-github-username>/quiznova:latest`.

## Local development

Requirements: Node.js 20+, pnpm

```sh
cp .env.example .env   # set JWT_SECRET (and optional media keys)
pnpm install
pnpm dev
```

- App: http://localhost:5173
- Admin: http://localhost:5173/admin (username/password from your `.env`; if `ADMIN_PASSWORD` is unset, a random one is generated and printed once in the server logs)

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ADMIN_USERNAME` | recommended | Super-admin username (default: `admin`) |
| `ADMIN_PASSWORD` | recommended | Super-admin password; a random one is generated and printed once if unset |
| `JWT_SECRET` | **yes** | Auth token secret, min 32 chars — generate with `openssl rand -hex 32`. The server refuses to start without it |
| `ALLOWED_DOMAIN` | no | Restrict self-registration to one email domain; empty allows any valid email |
| `UNSPLASH_ACCESS_KEY` | no | Stock-photo search in the Quiz Studio media picker |
| `GIPHY_API_KEY` | no | GIF search in the Quiz Studio media picker |
| `DATA_DIR` | no | Data directory (Docker sets `/data`); defaults to `./data` |
| `DOMAIN` | no | Caddy automatic HTTPS domain (Docker/Caddy deployments) |

Never commit `.env` — it is git-ignored. Keep real secrets in your hosting provider's environment settings.

## Question types

| Type | How it works |
|---|---|
| **Single choice** | One correct option out of several. The only type that supports the 50/50 joker. |
| **Multiple answers** | Several correct options — the player must select exactly the right set. |
| **True / False** | Two fixed options. |
| **Open text** | Free text input, matched case- and whitespace-insensitively. |
| **Closest to** | Numeric guess on a slider within a configured range. Exact match scores full points; otherwise partial credit by distance. |
| **Fill in the blank** | Question text with `___` markers; each blank accepts one or more answers. Partial credit per blank matched. |
| **Ordering** | Arrange items in the correct order (items are shuffled per question). Partial credit per item in the right place. |
| **Locate on map** | Drop a pin on a map. Within 50 km counts as correct; beyond that, points decay exponentially with distance. |

Each question can also have:

- **Base score** and **time limit** (defaults: 500 pts, 20 s)
- **Image**, or **YouTube audio/video** with a start offset (`?t=SECONDS`) — audio plays hidden for music rounds
- **Markdown code blocks** in the question text (great for programming quizzes)
- **Image URLs as answer options** (mixable with text)
- **Explanation** shown after the reveal
- **Tags** (topic, difficulty) aggregated into the lobby intro screen

## Generate quizzes with AI

Use **any AI** — ChatGPT, Claude, Gemini, or a local model — to turn a document into a full quiz. No API key or integration is built in; you bring your own AI and paste the result.

1. In the admin panel, open **Create Quiz** and switch to **Paste JSON**.
2. Click **Copy prompt** (instructions + JSON schema) — or **Copy example** for a full sample quiz. Paste into your AI chat and attach a document or describe a topic.
3. Copy the AI's JSON output back into **Paste JSON**, click **Apply to studio** to edit as slides, then save.

Review AI-generated questions before hosting — AI can misread facts or pick wrong answers.

## Scoring

- **Base score** — configurable per question (default 500 pts) for a correct answer
- **Speed bonus** — order-based: the first correct answer gets +200, decaying linearly down to +10 for the last
- **Streak bonus** — from the 3rd consecutive correct answer, +50 pts per extra streak level
- **Partial credit** — closest-to, fill-blank, ordering, and map questions award a fraction of the base score
- The host can remove a player's points for a specific question during the game

All values are editable in the admin settings.

## Running a game

1. **Create a quiz** — build it in the editor, or generate it with AI (see above)
2. **Start a session** — a unique 6-digit PIN is generated; players join from their phones
3. **Lobby** — players appear live; a pre-game modal lets you enable jokers and tweak streak scoring for this game only
4. **Play** — server-side timer per question; auto-reveals when time runs out or everyone answered
5. **Reveal** — correct answer, per-option vote distribution, explanation, and optionally the live leaderboard
6. **Podium** — confetti finale; optionally a spinner picks a random player as the next quiz maker

### Jokers (opt-in per game, once each per player)

- **Pass** — skip a question and still earn a configured score
- **50/50** — eliminate two wrong options (single choice only)

### Players

- Join with PIN + username + avatar; every new account gets a random avatar from the library
- Live answered-count while waiting; score, streak, and rank after each question
- **Reconnect-safe** — reloading the page or switching tabs restores the game state, even across a server restart

## Admin & accounts

- **Two roles** — super admin and regular users; users only see and host their own quizzes
- **User management** (super admin) — list users, ban/unban, reset passwords, delete
- **Session history** — past games with per-player answers, delete sessions, force-end running sessions
- **Settings UI** — app name/subtitle, timing, scoring, leaderboard visibility, max players, auto-advance
- **Avatar packs** — bulk-upload avatar images for players to pick from

## Load testing

Manual only — not run in CI:

```sh
cd server
pnpm load-test --url http://localhost:3000 \
  --email admin --password <admin password> \
  --players 100 --sessions 1 --questions 5 --time 15
```

It logs in as admin, creates a throwaway quiz, spins up bot players over real socket.io connections, plays the game, prints latency percentiles and resource summaries, then deletes what it created (unless `--keep`).

## Development workflow

```sh
pnpm typecheck   # TypeScript checks for client and server
pnpm build       # production build
pnpm test        # server test suite (node:test)
pnpm lint        # biome lint
```

## Stack

- **Frontend** — React, TypeScript, Vite, Tailwind CSS
- **Backend** — Node.js, Express, Socket.IO
- **Database** — SQLite
- **Proxy** — Caddy (auto HTTPS)

## License

MIT — see [LICENSE](LICENSE). Includes code originally copyright (c) 2026 Lawndlwd (Quizz); modifications copyright (c) 2026 Sahil Bansod.
