#!/usr/bin/env python3
"""
Compare the legacy dictionary decoder with liblouis on a folder of samples.

Sample format (``*.json`` in the folder, either one object or a list):

    {"language": "english_g2", "braille": "⠮ ⠉⠁⠞", "expected": "the cat"}

Run from ``backend/``:

    python tools/compare_translation.py path/to/samples

Only ``language`` and ``braille`` are required; ``expected`` enables the CER
report.  The script exercises the same routing code as the API, so it also
verifies that liblouis is installed and that the tables load.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from core import liblouis_translator as lt  # noqa: E402
from core.translator import translate_only  # noqa: E402


def _normalise(text: str) -> str:
    return " ".join((text or "").split())


def _levenshtein(reference: str, hypothesis: str) -> int:
    """Iterative Levenshtein distance (no external dependency)."""
    if reference == hypothesis:
        return 0
    if not reference:
        return len(hypothesis)
    if not hypothesis:
        return len(reference)

    previous = list(range(len(hypothesis) + 1))
    for i, ref_char in enumerate(reference, start=1):
        current = [i]
        for j, hyp_char in enumerate(hypothesis, start=1):
            current.append(
                min(
                    current[j - 1] + 1,
                    previous[j] + 1,
                    previous[j - 1] + (ref_char != hyp_char),
                )
            )
        previous = current
    return previous[-1]


def _cer(reference: str, hypothesis: str) -> float:
    reference = _normalise(reference)
    hypothesis = _normalise(hypothesis)
    if not reference:
        return 0.0 if not hypothesis else 1.0
    return _levenshtein(reference, hypothesis) / len(reference)


def _translate_with(engine: str, braille: str, language: str) -> str:
    previous = os.environ.get(lt.ENGINE_ENV)
    os.environ[lt.ENGINE_ENV] = engine
    try:
        return translate_only(braille, language)
    finally:
        if previous is None:
            os.environ.pop(lt.ENGINE_ENV, None)
        else:
            os.environ[lt.ENGINE_ENV] = previous


def _load_samples(folder: Path):
    for path in sorted(folder.glob("*.json")):
        payload = json.loads(path.read_text(encoding="utf-8"))
        entries = payload if isinstance(payload, list) else [payload]
        for index, entry in enumerate(entries):
            if not isinstance(entry, dict) or "braille" not in entry or "language" not in entry:
                raise ValueError(f"{path.name}: sample {index} needs 'braille' and 'language'")
            yield path.name, index, entry


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, help="directory containing *.json samples")
    args = parser.parse_args(argv)

    if not args.folder.is_dir():
        parser.error(f"{args.folder} is not a directory")

    print(f"liblouis available: {lt.is_available()} (version: {lt.version()})")
    if not lt.is_available():
        print("warning: install liblouis to compare; both columns will use the legacy decoder")
    print(f"engine setting: {lt.engine_setting()}\n")

    total = 0
    legacy_cer = 0.0
    liblouis_cer = 0.0
    scored = 0

    header = f"{'sample':<40} {'language':<12} {'legacy CER':>10} {'liblouis CER':>12}"
    print(header)
    print("-" * len(header))

    for filename, index, entry in _load_samples(args.folder):
        language = str(entry["language"])
        braille = str(entry["braille"])
        legacy = _translate_with("legacy", braille, language)
        modern = _translate_with("auto", braille, language)
        label = f"{filename}#{index}" if index else filename

        if "expected" in entry:
            expected = str(entry["expected"])
            legacy_score = _cer(expected, legacy)
            modern_score = _cer(expected, modern)
            legacy_cer += legacy_score
            liblouis_cer += modern_score
            scored += 1
            print(f"{label[:40]:<40} {language:<12} {legacy_score:>10.3f} {modern_score:>12.3f}")
        else:
            print(f"{label[:40]:<40} {language:<12} {'-':>10} {'-':>12}")
            print(f"  legacy  : {legacy!r}")
            print(f"  liblouis: {modern!r}")
        total += 1

    print(f"\n{total} sample(s)")
    if scored:
        print(f"mean CER  legacy: {legacy_cer / scored:.3f}")
        print(f"mean CER liblouis: {liblouis_cer / scored:.3f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
