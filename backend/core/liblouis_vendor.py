"""Vendored liblouis runtime for hosts without system packages.

The Docker image installs liblouis system-wide, so it never needs this module.
Hugging Face Gradio-SDK Spaces ignore the Dockerfile and only install Python
and ``packages.txt`` dependencies, so the pinned liblouis 3.40.0 build is
shipped as a small archive under ``backend/vendor/liblouis`` and unpacked into
a writable temp directory on first use.

The archive is Linux x86_64 only.  ``activate()`` is a no-op on other
platforms, where the caller keeps using a system installation (or the legacy
dictionary decoder).
"""

from __future__ import annotations

import ctypes
import logging
import os
import platform
import sys
import tarfile
import tempfile
import threading

logger = logging.getLogger(__name__)

VERSION = "3.40.0"
ARCHIVE_NAME = f"liblouis-{VERSION}-linux-x86_64.tar.gz"
VENDOR_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "vendor",
    "liblouis",
)
ARCHIVE_PATH = os.path.join(VENDOR_DIR, ARCHIVE_NAME)

LIBRARY_FILE = "liblouis.so.20.1.5"
LIBRARY_SONAME = "liblouis.so.20"
READY_MARKER = ".ready"
_SUPPORTED_MACHINES = frozenset({"x86_64", "amd64"})

_lock = threading.Lock()
_activated = False
_directory: str | None = None
_error: str | None = None
# Keep loaded library handles alive for the lifetime of the process.
_handles: list = []


def supported() -> bool:
    """True when the vendored archive matches this platform."""
    return (
        sys.platform.startswith("linux")
        and platform.machine().lower() in _SUPPORTED_MACHINES
    )


def archive_path() -> str:
    """Absolute path of the bundled archive."""
    return ARCHIVE_PATH


def directory() -> str | None:
    """Directory the archive was unpacked into, or ``None``."""
    return _directory


def error() -> str | None:
    """Last activation error, or ``None``."""
    return _error


def activated() -> bool:
    """True once the vendored library has been loaded."""
    return _activated


def target_directory() -> str:
    """Where the archive is (or would be) unpacked."""
    override = (os.getenv("LIBLOUIS_VENDOR_DIR") or "").strip()
    if override:
        return os.path.abspath(os.path.expanduser(override))
    return os.path.join(tempfile.gettempdir(), f"braille-liblouis-{VERSION}")


def _ready(destination: str) -> bool:
    return (
        os.path.isfile(os.path.join(destination, READY_MARKER))
        and os.path.isfile(os.path.join(destination, "lib", LIBRARY_FILE))
        and os.path.isdir(os.path.join(destination, "tables"))
        and os.path.isdir(os.path.join(destination, "python", "louis"))
    )


def _validate_members(bundle: tarfile.TarFile) -> None:
    """Reject absolute paths, traversal and anything that is not a file/dir."""
    for member in bundle.getmembers():
        name = member.name.replace("\\", "/")
        parts = [part for part in name.split("/") if part not in ("", ".")]
        if name.startswith("/") or ".." in parts:
            raise ValueError(f"unsafe path in vendored liblouis archive: {member.name!r}")
        if not (member.isfile() or member.isdir()):
            raise ValueError(
                f"unsupported member in vendored liblouis archive: {member.name!r}"
            )


def _extract(archive: str, destination: str) -> None:
    os.makedirs(destination, exist_ok=True)
    with tarfile.open(archive, "r:gz") as bundle:
        _validate_members(bundle)
        if hasattr(tarfile, "data_filter"):  # Python 3.12+
            bundle.extractall(destination, filter="data")
        else:  # pragma: no cover - Python 3.10/3.11
            bundle.extractall(destination)


def _load(destination: str) -> None:
    """Preload the native library and expose its bindings and tables."""
    library = os.path.join(destination, "lib", LIBRARY_FILE)
    # Load by absolute path.  The object records its SONAME
    # (liblouis.so.20), so the bindings' ctypes.CDLL("liblouis.so.20")
    # resolves to this handle without LD_LIBRARY_PATH.
    handle = ctypes.CDLL(library, mode=getattr(ctypes, "RTLD_GLOBAL", 0))
    _handles.append(handle)

    tables = os.path.join(destination, "tables")
    if os.path.isdir(tables):
        os.environ.setdefault("LOUIS_TABLEPATH", tables)

    bindings = os.path.join(destination, "python")
    if os.path.isdir(bindings) and bindings not in sys.path:
        sys.path.insert(0, bindings)


def activate() -> bool:
    """Unpack and load the vendored liblouis, or return ``False``.

    Safe to call repeatedly; extraction happens once per container and the
    result is cached in memory.  On Windows/macOS this returns ``False``
    without touching the filesystem.
    """
    global _activated, _directory, _error

    if _activated:
        return True
    if not supported():
        return False

    with _lock:
        if _activated:
            return True

        destination = target_directory()
        try:
            if not _ready(destination):
                if not os.path.isfile(ARCHIVE_PATH):
                    raise FileNotFoundError(
                        f"vendored liblouis archive not found: {ARCHIVE_PATH}"
                    )
                logger.info(
                    "Unpacking vendored liblouis %s into %s", VERSION, destination
                )
                _extract(ARCHIVE_PATH, destination)
                with open(
                    os.path.join(destination, READY_MARKER), "w", encoding="utf-8"
                ) as marker:
                    marker.write(VERSION)

            _load(destination)
        except Exception as exc:
            _error = f"{type(exc).__name__}: {exc}"
            logger.warning(
                "Vendored liblouis could not be activated from %s: %s",
                ARCHIVE_PATH,
                exc,
            )
            return False

        _directory = destination
        _activated = True
        _error = None
        logger.info(
            "Vendored liblouis %s ready (tables: %s)",
            VERSION,
            os.environ.get("LOUIS_TABLEPATH"),
        )
        return True


def reset() -> None:
    """Forget activation state (tests only; unpacked files are kept)."""
    global _activated, _directory, _error
    _activated = False
    _directory = None
    _error = None
    _handles.clear()
