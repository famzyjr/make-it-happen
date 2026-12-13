# Make It Happen — Frontend

The React frontend for the Make It Happen productivity workspace. It provides
the landing page, registration and login screens, the dashboard, task
management, and the weekly planner.

## Stack

- React 19
- Vite 8
- React Router 7
- Tailwind CSS 4
- React Hook Form + Zod
- Lucide icons, Recharts, Sonner

## Prerequisites

- Node.js 22.12 or newer (Node 20 works but some Vite tooling warns)
- npm 10 or newer
- The FastAPI backend running (see [`../server_api/README.md`](../server_api/README.md))

## Getting started

```bash
cd client
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm run dev
```

The app runs at `http://localhost:5173`.

If you skip the `.env` file, the frontend defaults to
`http://localhost:8000` for API requests.

## Environment variables

Create `client/.env` from `client/.env.example`:

```env
VITE_API_URL=http://localhost:8000
```

| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:8000` | Base URL of the FastAPI backend |

Vite only exposes variables prefixed with `VITE_`. Restart the dev server after
changing them.

## Scripts

```bash
npm run dev       # Start Vite with hot reload
npm run build     # Production build into dist/
npm run preview   # Serve the production build locally
npm run lint      # Run ESLint
npm test          # Run mocked frontend regression tests
```

## Routes

| Route | Access | Description |
| --- | --- | --- |
| `/` | Public | Landing page |
| `/login` | Public | Sign in |
| `/register` | Public | Create an account |
| `/forgot-password` | Public | Password reset placeholder |
| `/dashboard` | Protected | Main workspace |

Protected routes use `src/routes/ProtectedRoute.jsx`. Visitors without a valid
session are redirected to `/login`.

## Authentication integration

The frontend talks to the FastAPI auth API through
`src/services/authService.js`:

| Action | Request |
| --- | --- |
| Register | `POST /api/auth/register` |
| Login | `POST /api/auth/login` |
| Validate session | `GET /api/auth/me` |
| Logout | `POST /api/auth/logout` |

`src/context/AuthContext.jsx` owns the bearer session. The token is stored under
`make-it-happen-token` and validated with `/api/auth/me` before protected data is
loaded. Authenticated providers are mounted beneath a session-keyed boundary;
protected requests capture that session's bearer token and reject stale results.
Logout clears local session state immediately, then reports whether server
revocation was confirmed.

Unsaved Capture inbox items, AI conversations, and AI schedule proposals are
session-memory-only. They are discarded when the session ends and do not survive
a page reload. Schedules and tasks already saved through the backend remain
available to their authenticated owner.

Register and login forms validate input with Zod before submitting. Server
errors such as duplicate emails or invalid credentials are shown in the form.

## Project structure

```text
client/
├── public/                 # Static assets
├── src/
│   ├── assets/             # Images and icons
│   ├── components/
│   │   ├── Auth/           # Login, register, password field, auth layout
│   │   ├── ai-assistant/   # AI assistant UI
│   │   ├── dashboard/      # Dashboard widgets
│   │   ├── planner/        # Weekly calendar components
│   │   └── tasks/          # Task forms and cards
│   ├── context/            # Auth, task, and schedule providers
│   ├── data/               # Demo dashboard data
│   ├── layouts/            # Dashboard layout
│   ├── pages/              # Landing, dashboard, planner, tasks
│   ├── routes/             # ProtectedRoute
│   ├── services/           # Auth API and browser storage helpers
│   ├── App.jsx             # Route definitions
│   ├── index.css           # Tailwind and theme tokens
│   └── main.jsx            # App entry point
├── .env.example
├── eslint.config.js
├── index.html
├── package.json
├── package-lock.json
├── vercel.json
└── vite.config.js
```

## Build and deploy

```bash
npm run build
```

The output is written to `client/dist/`. Deploy that folder to any static host.
`vercel.json` contains the rewrite needed for React Router on Vercel.

When deploying, set `VITE_API_URL` to the public backend URL and add the
frontend origin to the backend's `CORS_ORIGINS`.

## Troubleshooting

- **"Unable to reach the server"** — start the backend and verify
  `VITE_API_URL`.
- **CORS error** — add the frontend origin to `server_api/.env` under
  `CORS_ORIGINS` and restart the API.
- **Changes to `.env` are ignored** — restart `npm run dev`.
- **Session disappears after refresh** — the backend may have been restarted
  with a different database, or the session expired.
