# Third-party notices

## liblouis

`backend/core/liblouis_translator.py` uses [liblouis](https://liblouis.io), the
open-source Braille translator/back-translator used by NVDA, JAWS, BRLTTY and most
Braille note-takers.

- Source: <https://github.com/liblouis/liblouis>
- Version: pinned to **3.40.0** in `backend/Dockerfile`
- License: **LGPL-2.1-or-later** (`COPYING.LESSER` in the liblouis source tree)
- Python bindings: the pure-ctypes `louis` module shipped in liblouis' `python/` directory
- Translation tables: distributed with liblouis; individual tables keep their own
  copyright notices and are licensed under the LGPL-2.1+ unless stated otherwise.

The Docker build compiles liblouis from the pinned release tarball and copies
`COPYING.LESSER` to `/usr/share/doc/liblouis/COPYING.LESSER` in the runtime image.
Liblouis is dynamically linked; if you redistribute a modified liblouis, keep its
source available as required by the LGPL.

liblouis is an optional dependency for local development. When it is not installed,
the translator in `backend/core/translator.py` is used instead and the application
continues to work.
