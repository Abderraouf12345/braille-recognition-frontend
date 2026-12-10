#!/usr/bin/env python3
"""
A/B the empty-box filter on a folder of real Braille page photos.

Run from ``backend/``:

    python tools/compare_empty_filter.py photos/
    python tools/compare_empty_filter.py photos/ --language french_g2 --threshold 0.05

Each page is decoded twice with the real pipeline, once with
``EMPTY_BOX_FILTER=off`` and once with ``EMPTY_BOX_FILTER=on``, and the Braille
output, cell counts and the filter's own statistics are printed side by side.

This is the end-to-end counterpart of the notebook's "Does it help the current
model?" cell: the notebook scores dataset crops, this scores the boxes the
detector actually produces on a photo, which is where a framing or threshold
regression would show up.

Corners default to the full image; pass ``--corners`` for photos that still
contain background around the page, using the UI's clockwise order:

    --corners "x1,y1 x2,y2 x3,y3 x4,y4"   (top-left, top-right, bottom-right, bottom-left)
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from core import empty_box_filter as ebf  # noqa: E402
from core.model import load_model  # noqa: E402
from core.processor import BrailleProcessor  # noqa: E402

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
BLANK = "\u2800"
LIGHT_DIRECTION = np.array([0.0, -1.0], dtype=np.float32)


def _parse_corners(spec: str | None, image) -> np.ndarray:
    if spec:
        points = [tuple(map(float, chunk.split(","))) for chunk in spec.split()]
        if len(points) != 4:
            raise SystemExit("--corners needs four points: 'x,y x,y x,y x,y'")
        return np.float32(points)
    height, width = image.shape[:2]
    return np.float32([[0, 0], [width - 1, 0], [width - 1, height - 1], [0, height - 1]])


def _configure(mode: str, threshold: float) -> dict:
    os.environ[ebf.MODE_ENV] = mode
    os.environ[ebf.THRESHOLD_ENV] = str(threshold)
    ebf.reset()
    return ebf.load()


def _decode(processor, image, corners, language: str, mode: str, threshold: float):
    state = _configure(mode, threshold)
    started = time.perf_counter()
    braille, translated, _ = processor.process(image, corners, LIGHT_DIRECTION, language)
    elapsed = time.perf_counter() - started
    return {
        "braille": braille,
        "translated": translated,
        "elapsed": elapsed,
        "filter": state,
        "page": ebf.status().get("last_page", {}),
    }


def _cell_counts(braille: str) -> tuple[int, int]:
    cells = [char for char in braille if char != "\n"]
    return len(cells), sum(1 for char in cells if char == BLANK)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("folder", type=Path, help="directory containing page images")
    parser.add_argument("--language", default="arabic", help="translation language key (default: arabic)")
    parser.add_argument(
        "--threshold",
        type=float,
        default=ebf.DEFAULT_THRESHOLD,
        help=f"empty/character probability threshold (default: {ebf.DEFAULT_THRESHOLD})",
    )
    parser.add_argument("--corners", default=None, help="page corners: 'x,y x,y x,y x,y'")
    args = parser.parse_args(argv)

    if not args.folder.is_dir():
        parser.error(f"{args.folder} is not a directory")

    images = sorted(p for p in args.folder.iterdir() if p.suffix.lower() in IMAGE_SUFFIXES)
    if not images:
        parser.error(f"no images found in {args.folder}")

    load_model()

    off_state = _configure(ebf.MODE_OFF, args.threshold)
    on_state = _configure(ebf.MODE_ON, args.threshold)
    print(f"filter off : {off_state['mode']}")
    if on_state["enabled"]:
        print(f"filter on  : {on_state['parameters']:,} params, threshold {on_state['threshold']}")
    else:
        print(f"filter on  : UNAVAILABLE ({on_state['error']}) - both runs will match")
    print(f"language   : {args.language}")
    print(f"images     : {len(images)}\n")

    processor = BrailleProcessor()
    identical = 0
    blank_removed = 0

    for path in images:
        image = cv2.imdecode(np.fromfile(str(path), np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            print(f"{path.name}: could not be decoded, skipped")
            continue
        corners = _parse_corners(args.corners, image)

        baseline = _decode(processor, image, corners, args.language, ebf.MODE_OFF, args.threshold)
        filtered = _decode(processor, image, corners, args.language, ebf.MODE_ON, args.threshold)

        cells_off, blanks_off = _cell_counts(baseline["braille"])
        cells_on, blanks_on = _cell_counts(filtered["braille"])
        page = filtered["page"]
        same = baseline["braille"] == filtered["braille"]

        print(f"{path.name}  ({baseline['elapsed']:.1f}s off / {filtered['elapsed']:.1f}s on)")
        print(
            f"  boxes {page.get('boxes', '?')}  scored {page.get('scored', '?')}  "
            f"flagged empty {page.get('flagged', '?')}"
            + ("  [page guard tripped]" if page.get("guard_tripped") else "")
        )
        print(f"  cells {cells_off} -> {cells_on}   blank cells {blanks_off} -> {blanks_on}")
        print(f"  braille identical: {'yes' if same else 'NO'}")

        if not same:
            for index, (before, after) in enumerate(
                zip(baseline["braille"].splitlines(), filtered["braille"].splitlines()), start=1
            ):
                if before != after:
                    print(f"    line {index} off: {before!r}")
                    print(f"    line {index} on : {after!r}")

        preview = filtered["translated"].replace("\n", " ").strip()
        if preview:
            print(f"  translation: {preview[:160]}")

        identical += int(same)
        blank_removed += max(0, blanks_off - blanks_on)
        print()

    print(f"{len(images)} page(s): {identical} identical, {len(images) - identical} changed")
    print(f"blank cells removed: {blank_removed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
