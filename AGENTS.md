# Braille Recognition — Agent Notes

Two independent apps in one tree: `frontend/` (Next.js 16.2.4 App Router) and
`backend/` (FastAPI + PyTorch). No CI; the backend has stdlib `unittest` tests under
`backend/tests/`. Root `final_code_for_interface.ipynb`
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
- `python -m unittest discover -s tests -v` — translation adapter tests; liblouis
  integration tests skip when the native library is absent
- `python tools/compare_translation.py <folder>` — A/B legacy vs liblouis on JSON samples
- `python tools/compare_empty_filter.py <folder>` — A/B the empty-box filter on page photos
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
- Empty-box filter: `core/empty_box_filter.py` + `backend/empty_box_filter.pth`
  (60,753 params, trained in `empty_box_filter_(2).ipynb`) scores every detected box for
  "holds dots" and **drops** dotless cells before inference, so they never reach the main
  model, the line assembler or the overlay. The crop is the detected box as-is: decoder
  boxes are already `2*horizontal_pitch` x `3*vertical_pitch`, the same framing the
  training generator produced, so extra padding must not be added.
  Env: `EMPTY_BOX_FILTER=auto|on|off` (default `auto`),
  `EMPTY_BOX_FILTER_PATH`, `EMPTY_BOX_FILTER_THRESHOLD` (default `0.1`, chosen on
  validation); `on` fails startup when the weights are unusable. `GET /health` reports
  `empty_box_filter` (enabled, threshold, parameters, `last_page`). Pages where >92% of
  boxes look empty are kept unfiltered as a guard against blurry or foreign photos.
- `core/processor.py` is a large OpenCV/Numba pipeline (`@njit(cache=True)`); first
  request is slow and compiles into `core/__pycache__`. It decodes 3-channel 32x32
  patches into 6-dot cells (U+2800 + bitmask).
- `processor.process()` returns `(braille, translated, overlay_base64)`.
  `/process` uses only braille+translation and returns HTTP 200 with
  `{success:false,error}` on failure; `/process-stream` emits SSE
  `overlay → braille → translation → done` (or `error`). The UI only uses the stream.
- Language keys: `arabic` (default fallback), `arabic_g2`, `french`, `french_g2`,
  `english_g1`, `english_g2`, `russian`, `chinese`, `shuangpin`, `raw`. Unknown keys
  silently fall back to Arabic. `arabic_g2`/`french_g2` are the contracted grade-2
  options exposed in the UI (shown as G1/G2 next to `arabic`/`french`); without
  liblouis they degrade to the base dictionary.
- Translation engine: full documents go through `core/liblouis_translator.py` when
  liblouis is installed (`TRANSLATION_ENGINE=auto`, the default). Per-cell overlay labels,
  `chinese`, `shuangpin` and `raw` always use the legacy dictionaries in
  `core/translator.py`. `TRANSLATION_ENGINE=legacy` disables liblouis;
  `TRANSLATION_ENGINE=liblouis` makes a broken install fail startup. The API uses
  `translate_only` for both full text and overlay labels; `translate_results` is kept
  for notebook/back-compat.
- liblouis tables: `arabic` → `ar-ar-g1.utb`, `french` → `fr-bfu-comp6.utb`
  (uncontracted), `english_g1/g2` → `en-ueb-g1/g2.ctb`, `russian` → `ru-litbrl.ctb`,
  `arabic_g2` → `ar-ar-g2.ctb`, `french_g2` → `fr-bfu-g2.ctb`. The grade-2 tables
  include their grade-1 base, so they also decode uncontracted pages.
  `unicode.dis` is always first so the processor's U+28xx cells are understood.
- liblouis is LGPL-2.1+ and not in `requirements.txt`. Two delivery paths exist:
  - Docker: `backend/Dockerfile` compiles pinned 3.40.0 from source.
  - Hugging Face **Gradio-SDK** Space (current deployment): SDK Spaces ignore the
    `Dockerfile`, so an unmodified 3.40.0 Linux x86_64 build is vendored in
    `backend/vendor/liblouis/` (single `.tar.gz`, ~3.9 MB). `core/liblouis_vendor.py`
    unpacks it into `<tmp>/braille-liblouis-3.40.0`, preloads `liblouis.so.20` by
    absolute path, sets `LOUIS_TABLEPATH` and adds the ctypes bindings to `sys.path`.
    A system install always wins; if neither exists, translation falls back to legacy.
  - Local Windows dev can install a release and set `LIBLOUIS_DLL_DIR` +
    `LOUIS_TABLEPATH`, or simply fall back to legacy.
  - Enable ZeroGPU/Gradio Space diagnostics via `GET /health` → `runtime.platform`,
    `translation.liblouis_source` (`system`/`vendored`) and
    `translation.vendor_directory`. See `backend/THIRD_PARTY_NOTICES.md` and
    `backend/vendor/liblouis/README.md`.
- To add a language, update `SUPPORTED_LANGUAGES` and `_legacy_translate` in
  `core/translator.py`; add a table entry in `core/liblouis_translator.py` if liblouis
  supports back-translation for it.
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
- Backend: `cd backend && python -m unittest discover -s tests -v`, start it, then
  `GET /health` (check `translation.engine` and `empty_box_filter.enabled`) and one
  small `/process-stream` request.
- With liblouis installed locally, the integration tests also round-trip English,
  French, Russian and Arabic through the real tables.
