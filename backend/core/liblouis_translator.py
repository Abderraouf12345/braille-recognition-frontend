"""
Optional Liblouis-backed Braille → text back-translation.

Liblouis (https://liblouis.io) is the reference open-source Braille translator
and back-translator used by NVDA, JAWS, BRLTTY and most Braille note-takers.
It is normally installed as a system dependency (native library + translation
tables); the Python bindings are the pure-ctypes ``louis`` module shipped with
liblouis.  When no system installation exists (Hugging Face Gradio-SDK Spaces),
the pinned build in ``core/liblouis_vendor.py`` is used instead.

This module is deliberately defensive:

* The ``louis`` import is lazy.  A machine without liblouis keeps working and
  silently falls back to the hand-written dictionaries in ``translator.py``.
* ``TRANSLATION_ENGINE`` can force ``auto`` (default), ``liblouis`` or
  ``legacy`` behaviour.
* Translation is done line by line.  If a line cannot be back-translated the
  caller receives ``None`` for that line and can fall back to the legacy
  decoder per line instead of losing the whole document.

Every language exposed in the UI that liblouis supports is mapped here,
including the contracted grade-2 variants of Arabic and French.  Chinese and
Shuangpin stay on the legacy decoder: the Chinese liblouis tables are marked
``direction:forward`` and this project needs Pinyin output rather than the
(currently unreliable) character output.
"""

from __future__ import annotations

import logging
import os
import re
import sys
import threading

try:
    from . import liblouis_vendor
except ImportError:  # pragma: no cover - allows `python core/liblouis_translator.py`
    import liblouis_vendor  # type: ignore[no-redef]

logger = logging.getLogger(__name__)

ENGINE_ENV = "TRANSLATION_ENGINE"
ENGINE_AUTO = "auto"
ENGINE_LIBLOUIS = "liblouis"
ENGINE_LEGACY = "legacy"
_ENGINE_CHOICES = (ENGINE_AUTO, ENGINE_LIBLOUIS, ENGINE_LEGACY)

#: Display table (Unicode Braille, U+2800–U+28FF) followed by the translation table.
#: ``unicode.dis`` is what lets liblouis consume the U+28xx cells produced by
#: ``core/processor.py`` directly.
_DEFAULT_TABLES: dict[str, list[str]] = {
    "arabic": ["unicode.dis", "ar-ar-g1.utb"],
    "french": ["unicode.dis", "fr-bfu-comp6.utb"],
    "english_g1": ["unicode.dis", "en-ueb-g1.ctb"],
    "english_g2": ["unicode.dis", "en-ueb-g2.ctb"],
    "russian": ["unicode.dis", "ru-litbrl.ctb"],
    # Contracted (grade 2) variants of the two base tables.  Both include their
    # grade-1 base, so they also decode uncontracted Braille correctly.
    "arabic_g2": ["unicode.dis", "ar-ar-g2.ctb"],
    "french_g2": ["unicode.dis", "fr-bfu-g2.ctb"],
}

#: Languages that always use the legacy dictionaries.
LEGACY_ONLY_LANGUAGES = frozenset({"chinese", "shuangpin", "raw"})

_BLANK = "\u2800"
_BLANK_RUN = re.compile(_BLANK + "+")

_louis = None
_import_error: str | None = None
_library_source: str | None = None
_vendor_directory: str | None = None
_load_lock = threading.Lock()
_call_lock = threading.Lock()
_tables_checked: dict[str, bool] = {}


# ── Engine selection ─────────────────────────────────────────────────────────

def engine_setting() -> str:
    """Return the configured engine (``auto``, ``liblouis`` or ``legacy``)."""
    value = (os.getenv(ENGINE_ENV) or ENGINE_AUTO).strip().lower()
    if value in _ENGINE_CHOICES:
        return value
    logger.warning(
        "Unknown %s=%r; valid values are %s. Using %s.",
        ENGINE_ENV,
        value,
        ", ".join(_ENGINE_CHOICES),
        ENGINE_AUTO,
    )
    return ENGINE_AUTO


def _windows_dll_dir() -> None:
    """Make liblouis.dll discoverable on Windows (Python 3.8+ ignores PATH)."""
    if os.name != "nt":
        return
    dll_dir = os.getenv("LIBLOUIS_DLL_DIR")
    if not dll_dir or not hasattr(os, "add_dll_directory"):
        return
    try:
        os.add_dll_directory(dll_dir)
    except OSError as exc:  # pragma: no cover - depends on the local install
        logger.warning("Could not add LIBLOUIS_DLL_DIR=%r: %s", dll_dir, exc)


def _get_louis():
    """Import and cache the ``louis`` ctypes module, or return ``None``.

    A system liblouis always wins.  When it is missing (for example on a
    Hugging Face Gradio-SDK Space) the pinned archive in ``vendor/liblouis``
    is unpacked and loaded instead.
    """
    global _louis, _import_error, _library_source, _vendor_directory

    if _louis is not None:
        return _louis
    if _import_error is not None:
        return None

    with _load_lock:
        if _louis is not None:
            return _louis
        if _import_error is not None:
            return None

        _windows_dll_dir()

        source = "system"
        try:
            import louis as module  # type: ignore[import-not-found]
        except Exception as exc:  # ImportError, OSError from ctypes, ...
            system_error = f"{type(exc).__name__}: {exc}"
            if not liblouis_vendor.activate():
                _import_error = system_error
                if liblouis_vendor.error():
                    _import_error += f"; vendored liblouis: {liblouis_vendor.error()}"
                logger.warning(
                    "liblouis Python bindings could not be imported (%s); "
                    "the legacy translator will be used. Install liblouis, ship "
                    "the vendored archive, or set %s=legacy to silence this warning.",
                    _import_error,
                    ENGINE_ENV,
                )
                return None

            source = "vendored"
            # A failed import may have left a partial module behind.
            sys.modules.pop("louis", None)
            try:
                import louis as module  # type: ignore[import-not-found]
            except Exception as vendored_exc:
                _import_error = (
                    f"{system_error}; vendored liblouis: "
                    f"{type(vendored_exc).__name__}: {vendored_exc}"
                )
                logger.warning(
                    "liblouis Python bindings could not be imported (%s); "
                    "the legacy translator will be used.",
                    _import_error,
                )
                return None

        _louis = module
        _library_source = source
        _vendor_directory = (
            liblouis_vendor.directory() if source == "vendored" else None
        )
        return _louis


def is_available() -> bool:
    """True when the ``louis`` bindings can be imported."""
    return _get_louis() is not None


def version() -> str | None:
    """Return the native liblouis version, or ``None`` when unavailable."""
    module = _get_louis()
    if module is None:
        return None
    try:
        return module.version()
    except Exception:  # pragma: no cover - defensive
        return None


def engine_name() -> str:
    """Return the engine that will actually be used (``liblouis`` or ``legacy``)."""
    if engine_setting() == ENGINE_LEGACY:
        return ENGINE_LEGACY
    return ENGINE_LIBLOUIS if _get_louis() is not None else ENGINE_LEGACY


def tables_for(language: str) -> list[str] | None:
    """Return the liblouis table list for ``language``, or ``None``."""
    tables = _DEFAULT_TABLES.get((language or "").strip().lower())
    return list(tables) if tables else None


def supported_languages() -> list[str]:
    return sorted(_DEFAULT_TABLES)


def import_error() -> str | None:
    return _import_error


# ── Braille normalisation ────────────────────────────────────────────────────

def normalize_braille_line(line: str) -> str:
    """
    Normalise one Braille line for liblouis.

    The processor inserts one ``U+2800`` blank cell per missing cell, so real
    word gaps can contain several blanks.  Liblouis would turn each of them
    into a space, producing ``"he  llo"``-style output and confusing
    contractions, so runs of blanks are collapsed to a single word gap.
    ASCII spaces/tabs are braille blanks as well.
    """
    if not line:
        return ""

    line = line.replace("\r", "")
    line = line.replace("\t", _BLANK).replace(" ", _BLANK)
    line = _BLANK_RUN.sub(_BLANK, line)
    return line.strip(_BLANK)


def _sanitize(text: str) -> str:
    if not text:
        return ""
    # liblouis can emit NULs for undefined dot patterns; never leak them.
    return text.replace("\x00", "").strip()


# ── Translation ──────────────────────────────────────────────────────────────

def back_translate_lines(braille_text: str, language: str) -> list[str | None] | None:
    """
    Back-translate every line of ``braille_text``.

    Returns:
        * ``None`` when liblouis is disabled, unavailable, or has no table for
          the requested language (caller should use the legacy decoder).
        * Otherwise one entry per input line.  ``None`` marks a line that
          liblouis could not translate; the caller can fall back per line.
    """
    if engine_name() != ENGINE_LIBLOUIS:
        return None

    tables = tables_for(language)
    if not tables:
        return None
    if _tables_checked.get(language) is False:
        # Startup validation already proved this table set cannot be loaded;
        # skip the per-line failure/log spam and let the caller fall back.
        return None

    module = _get_louis()
    if module is None:  # pragma: no cover - engine_name checks this
        return None

    results: list[str | None] = []
    for raw_line in (braille_text or "").split("\n"):
        line = normalize_braille_line(raw_line)
        if not line:
            results.append("")
            continue
        try:
            with _call_lock:
                translated = module.backTranslateString(tables, line)
        except Exception as exc:
            logger.warning(
                "liblouis back-translation failed for %s (%s): %s",
                language,
                ",".join(tables),
                exc,
            )
            results.append(None)
            continue
        results.append(_sanitize(translated))

    return results


def back_translate(braille_text: str, language: str) -> str | None:
    """Back-translate a whole document, or return ``None`` to use the fallback."""
    lines = back_translate_lines(braille_text, language)
    if lines is None or any(line is None for line in lines):
        return None
    return "\n".join(lines)


# ── Startup / health ─────────────────────────────────────────────────────────

def check_tables() -> dict[str, bool]:
    """
    Load every configured table once and report which ones work.

    Raises when ``TRANSLATION_ENGINE=liblouis`` is forced and a table is broken;
    in ``auto`` mode problems are only logged and the affected language falls
    back to the legacy decoder at request time.
    """
    global _tables_checked

    setting = engine_setting()
    if setting == ENGINE_LEGACY:
        _tables_checked = {}
        return {}

    module = _get_louis()
    if module is None:
        _tables_checked = {}
        if setting == ENGINE_LIBLOUIS:
            raise RuntimeError(
                f"{ENGINE_ENV}=liblouis was requested but liblouis is unavailable "
                f"({_import_error}). Install liblouis or set {ENGINE_ENV}=legacy."
            )
        return {}

    checked: dict[str, bool] = {}
    failures: list[str] = []
    for language, tables in _DEFAULT_TABLES.items():
        try:
            module.checkTable(tables)
        except Exception as exc:
            checked[language] = False
            failures.append(f"{language} ({','.join(tables)}): {exc}")
            logger.error(
                "liblouis table check failed for %s (%s): %s",
                language,
                ",".join(tables),
                exc,
            )
        else:
            checked[language] = True

    _tables_checked = checked

    if failures and setting == ENGINE_LIBLOUIS:
        raise RuntimeError("liblouis table validation failed: " + "; ".join(failures))

    return checked


def startup_check() -> dict:
    """Validate the engine at FastAPI startup and return a status snapshot."""
    check_tables()
    status = check_tables_snapshot()
    if engine_name() == ENGINE_LIBLOUIS:
        logger.info(
            "Translation engine: liblouis %s (%d/%d tables ready)",
            version(),
            sum(1 for ok in _tables_checked.values() if ok),
            len(_DEFAULT_TABLES),
        )
    else:
        logger.info("Translation engine: legacy dictionary decoder")
    return status


def check_tables_snapshot() -> dict:
    """Health-friendly status without mutating the checked-table cache."""
    setting = engine_setting()
    # Do not probe the native library when the engine is explicitly disabled;
    # importing it would only produce a misleading warning in the logs.
    module = None if setting == ENGINE_LEGACY else _get_louis()
    checked = [ok for ok in _tables_checked.values()]
    return {
        "configured_engine": setting,
        "engine": engine_name(),
        "liblouis_available": module is not None,
        "liblouis_version": version() if module is not None else None,
        "liblouis_source": _library_source,
        "vendor_directory": _vendor_directory,
        "vendor_error": liblouis_vendor.error(),
        "import_error": _import_error,
        "table_path": os.getenv("LOUIS_TABLEPATH") or None,
        "tables_ready": sum(1 for ok in checked if ok),
        "tables_failed": sum(1 for ok in checked if not ok),
        "legacy_only_languages": sorted(LEGACY_ONLY_LANGUAGES),
        "tables": {
            language: {
                "files": list(tables),
                "checked": _tables_checked.get(language),
            }
            for language, tables in sorted(_DEFAULT_TABLES.items())
        },
    }
