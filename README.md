# Tetragon — Full-Stack Strategy Game

Complete full-stack **Tetragon** (Dots & Boxes + Premium Homes + Power-Ups + Chain-Aware AI + Real-Money Compliance) web application organized for independent **Vercel (frontend)** and **Render (backend)** deployment.

## Folder Structure

```text
Tetragon/
├── backend/              # Express + WebSocket (/ws) + Neon Postgres / Atomic JSON store (Deploy to Render)
│   ├── controllers/
│   ├── middleware/
│   ├── prisma/
│   ├── routes/
│   ├── shared/
│   ├── socket/
│   ├── utils/
│   ├── workers/
│   ├── .env.example
│   ├── .node-version     # Pins Node 22.18+ for native TS execution
│   ├── package.json
│   └── server.ts
├── frontend/             # React 19 + Vite + Tailwind v4 SPA (Deploy to Vercel)
│   ├── public/
│   ├── src/
│   │   └── shared/       # Self-contained copy of shared game/domain modules (in exported ZIP)
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vercel.json
│   └── vite.config.ts
├── prisma/               # Prisma schema reference
├── render.yaml           # One-click Render Blueprint for backend
└── README.md
```

---

## 1. Run Locally in Your IDE

Requires **Node.js 22.18+** (`node -v`).

### Terminal 1 — Backend (`http://localhost:3000`)
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```
Verify: open `http://localhost:3000/api/health` → `{ "ok": true, ... }`.

### Terminal 2 — Frontend (`http://localhost:5173`)
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```
Keep `VITE_API_URL` and `VITE_WS_URL` **empty** locally — `frontend/vite.config.ts` automatically proxies `/api` and `/ws` to `http://localhost:3000`.

Open `http://localhost:5173` and verify:
1. Play a quick AI match (check that moves respond immediately).
2. Register / Sign In (or claim Super Admin on first run).
3. Test Wallet, Store, Social, and Geo Compliance Hub.

> **Note:** Local accounts/data are stored in `backend/data/tetragon.db.json` unless you provide a Neon Postgres `DATABASE_URL` in `backend/.env`.

---

## 2. Push to GitHub

From inside `Tetragon/`:
```bash
git init
git add .
git commit -m "Initial Tetragon full-stack commit"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/Tetragon.git
git push -u origin main
```
Make sure `.env` and `data/` are NOT committed (already ignored in `.gitignore`).

---

## 3. Deploy Backend on Render

1. Go to **https://dashboard.render.com** → **New** → **Web Service** (or **Blueprint** using `render.yaml`).
2. Connect your `Tetragon` GitHub repository.
3. Configure:
   - **Root Directory:** `backend`
   - **Runtime:** `Node` (Node 22.18+ is auto-selected via `backend/.node-version`)
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
4. Add Environment Variables:
   - `NODE_ENV` = `production`
   - `API_ONLY` = `true`
   - `DATABASE_URL` = *(your Neon Postgres connection string — strongly recommended because Render free disk is ephemeral)*
   - `ALLOWED_ORIGINS` = `https://your-vercel-domain.vercel.app` *(update right after Vercel deploy)*
   - `APP_URL` = `https://your-vercel-domain.vercel.app`
   - Optional: `REDIS_URL`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `CLOUDINARY_*`, `TELEGRAM_*`, `IPGEO_API_KEY`
5. Click **Create Web Service** and copy your Render URL, e.g.:
   `https://tetragon-backend.onrender.com`
6. Confirm `https://tetragon-backend.onrender.com/api/health` returns `{ "ok": true }`.

---

## 4. Deploy Frontend on Vercel

1. Go to **https://vercel.com/new** and import your `Tetragon` GitHub repository.
2. Configure:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `frontend`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add Environment Variables:
   - `VITE_API_URL` = `https://tetragon-backend.onrender.com`
   - `VITE_WS_URL` = `wss://tetragon-backend.onrender.com/ws`
4. Click **Deploy** and copy your Vercel URL, e.g.:
   `https://tetragon.vercel.app`

---

## 5. Final Connection & Verification

1. Return to **Render** → your backend service → **Environment**.
2. Set:
   - `ALLOWED_ORIGINS` = `https://tetragon.vercel.app`
   - `APP_URL` = `https://tetragon.vercel.app`
   *(Render auto-redeploys with the new CORS origin.)*
3. Open `https://tetragon.vercel.app` and verify:
   - Sign up / Sign in succeeds (`200`/`201` in DevTools Network tab).
   - Real-time multiplayer connects over `wss://tetragon-backend.onrender.com/ws`.
   - Deep-link refresh works without 404 (handled by `frontend/vercel.json`).
   - Super Admin can log in and control real-money country flags.
