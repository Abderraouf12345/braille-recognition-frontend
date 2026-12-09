# Third-party notices

## liblouis

`backend/core/liblouis_translator.py` uses [liblouis](https://liblouis.io), the
open-source Braille translator/back-translator used by NVDA, JAWS, BRLTTY and most
Braille note-takers.

- Source: <https://github.com/liblouis/liblouis>
- Version: pinned to **3.40.0**
- License: **LGPL-2.1-or-later** (`COPYING.LESSER` in the liblouis source tree)
- Python bindings: the pure-ctypes `louis` module shipped in liblouis' `python/` directory
- Translation tables: distributed with liblouis; individual tables keep their own
  copyright notices and are licensed under the LGPL-2.1+ unless stated otherwise.

Two delivery paths are supported:

1. **Docker** — `backend/Dockerfile` compiles liblouis 3.40.0 from the pinned
   release tarball and copies `COPYING.LESSER` to
   `/usr/share/doc/liblouis/COPYING.LESSER`.
2. **Hugging Face Gradio-SDK Spaces** — SDK Spaces ignore the `Dockerfile`, so
   the unmodified runtime is vendored as
   `backend/vendor/liblouis/liblouis-3.40.0-linux-x86_64.tar.gz`. The archive
   contains the shared library, translation tables, ctypes bindings, `COPYING`
   and `COPYING.LESSER`. `backend/core/liblouis_vendor.py` unpacks it into a
   writable temp directory at startup. See `backend/vendor/liblouis/README.md`
   for provenance, the SHA-256 checksum and rebuild instructions.

Liblouis is dynamically linked and unmodified. If you redistribute a modified
liblouis, keep its source available as required by the LGPL.

liblouis is an optional dependency for local development. When it is not installed,
the translator in `backend/core/translator.py` is used instead and the application
continues to work.
