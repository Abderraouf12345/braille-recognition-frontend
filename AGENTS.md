# Braille Recognition — Agent Notes

Two independent apps in one tree: `frontend/` (Next.js 16.2.4 App Router) and
`backend/` (FastAPI + PyTorch). No tests, no CI. Root `final_code_for_interface.ipynb`
and `best_braille_model_3_channel_augmented.pth` are research artifacts — the runtime
uses the copies under `backend/`.

## Repos
- Root git repo: branch `master`.
- `frontend/` contains its own `.git`: branch `main`, same remote as root.
- The root repo also tracks files under `frontend/`. Before committing, confirm which
  repo/history the change belongs to.

## Commands
Frontend (from `frontend/`):
- `npm run dev` — dev server on :3000
- `npm run lint` — bare `eslint` (there is no `next lint`)
- `npx tsc --noEmit` — typecheck (no script exists)
- `npm run build`

Backend (from `backend/`):
- `pip install -r requirements.txt` — CPU torch comes from the extra index
- `uvicorn main:app --reload --port 8000` — standalone local API
- `python app.py` — Hugging Face Spaces entrypoint, port 7860
- Smoke checks: `GET /health`, Swagger at `/docs`

## Local wiring
- By default the UI calls relative `/api/*`, which `frontend/app/api/[...path]/route.ts`
  proxies (body-streaming) to `https://abderraouf27-braille-backend.hf.space`.
- To use the local API, set `BACKEND_API_URL=http://localhost:8000` in
  `frontend/.env.local` (server-side proxy, no CORS). Direct calls need
  `NEXT_PUBLIC_API_URL=http://localhost:8000`; values containing `hf.space` are ignored.
- Backend CORS only allows `localhost:3000` and two Vercel domains.
- Do not add a `next.config` rewrite for the backend; the catch-all route owns proxying.

## Backend facts
- `app.py` is the HF entrypoint (imports `spaces`, runs a `@spaces.GPU` probe, port 7860);
  `main.py` is the standalone app (port 8000). Keep both import paths working.
- CPU is intentional: `core/model.py` pins `torch.device("cpu")` because ZeroGPU only
  exposes CUDA inside `@spaces.GPU`.
- Weights load at FastAPI startup into `model_3ch` from
  `backend/best_braille_model_3_channel_augmented.pth`. Model files are intentionally
  tracked (`!*.pth` in `.gitignore`).
- `core/processor.py` is a large OpenCV/Numba pipeline (`@njit(cache=True)`); first
  request is slow and compiles into `core/__pycache__`. It decodes 3-channel 32x32
  patches into 6-dot cells (U+2800 + bitmask).
- `processor.process()` returns `(braille, translated, overlay_base64)`.
  `/process` uses only braille+translation and returns HTTP 200 with
  `{success:false,error}` on failure; `/process-stream` emits SSE
  `overlay → braille → translation → done` (or `error`). The UI only uses the stream.
- Language keys: `arabic` (default fallback), `french`, `english_g1`, `english_g2`,
  `russian`, `chinese`, `shuangpin`, `raw`. Add a language in BOTH `translate_results`
  and `translate_only` in `core/translator.py` — the API uses the first for full text and
  the second for per-cell overlay labels. Unknown keys silently fall back to Arabic.
- `backend/.env` currently has only `GEMINI_API_KEY`; no backend code uses Gemini.

## Frontend facts
- Read `frontend/AGENTS.md` and `node_modules/next/dist/docs/` before writing Next.js
  code — this Next 16 version differs from common training data. `CLAUDE.md` imports it.
- Main UI: `app/page.tsx`; result panel/TTS: `components/ResultsPanel.tsx`; corner
  picking and light dial: `components/ImageWorkspace.tsx`, `components/LightDial.tsx`.
- The translated result is stored in a field named `arabic` regardless of language.
- Env: `BACKEND_API_URL`, `HF_TOKEN` (proxy auth), optional `UPSTASH_REDIS_*` (analytics
  no-ops without it), `NEXT_PUBLIC_SUPABASE_*` (hardcoded fallbacks exist),
  `ADMIN_SECRET_KEY` (defaults to `braille2026`).
- Supabase scan uploads are fire-and-forget; failures only log warnings and must not
  block recognition.

## Verify before finishing
- Frontend: `cd frontend && npm run lint && npx tsc --noEmit && npm run build`
- Backend: start it, then `GET /health` and one small `/process-stream` request.
