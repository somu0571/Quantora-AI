# Quantora AI Frontend

The React and Vite frontend for Quantora AI. It provides the NSE/US trading terminal, paper portfolio, authentication, and AI Lab.

## Run locally

From this directory:

```powershell
npm install
npm run dev
```

The development server defaults to `http://localhost:5173`. The backend, MongoDB, and AI service should also be running for authenticated trading and signal features.

Optional environment settings belong in `.env`:

```dotenv
VITE_API_URL=http://localhost:4000/api/v1
VITE_WS_URL=ws://localhost:4000
VITE_AI_URL=http://127.0.0.1:8000
VITE_GOOGLE_CLIENT_ID=
```

Google sign-in requires `VITE_GOOGLE_CLIENT_ID` to match the backend `GOOGLE_CLIENT_ID`.

## Checks

```powershell
npm run lint
npm run build
```

For full setup, backend and AI-service instructions, configuration, and the project disclaimer, see the [repository README](../README.md).
