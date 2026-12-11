"""
Empty-box filter: drops Braille cells that hold no dots before the main model
runs, so blank boxes stop costing a prediction and stop producing stray cells.

The network in ``backend/empty_box_filter.pth`` was trained outside this repo
(see ``empty_box_filter_(2).ipynb`` at the repo root).  It is a small 3-channel
CNN over a *whole cell* crop:

    block(Conv3x3, BN, ReLU, MaxPool2d(2)) x4  ->  AdaptiveMaxPool2d(1)
    ->  Flatten -> Dropout(0.2) -> Linear(64, 1)

It returns a logit; ``sigmoid(logit)`` is the probability that the box holds a
character, and ``p < threshold`` means "no dots".

The runtime crop is the detected box itself.  ``final_boxes`` come out of the
decoder as ``w = 2 * horizontal_pitch`` and ``h = 3 * vertical_pitch``, which is
exactly the framing the dataset generator used for training (a cell padded by
half a dot pitch on each side).  Adding extra padding here zooms out and makes
real characters score as empty, so the crop must not be expanded.

Flagged boxes are dropped before inference, like the notebook's cascade
experiment: the line assembler then rebuilds the word spaces from the distance
between the surviving boxes, and the overlay only draws real cells.

Environment:

* ``EMPTY_BOX_FILTER``          ``auto`` (default), ``on`` or ``off``
* ``EMPTY_BOX_FILTER_PATH``     weights path (default ``backend/empty_box_filter.pth``)
* ``EMPTY_BOX_FILTER_THRESHOLD`` probability below which a box is empty (0.1)

In ``auto`` mode missing or unreadable weights only log a warning and every box
is kept.  With ``EMPTY_BOX_FILTER=on`` a broken install fails startup loudly,
mirroring ``TRANSLATION_ENGINE``.
"""

from __future__ import annotations

import logging
import os
import threading

import numpy as np
import torch
import torch.nn as nn
from PIL import Image

logger = logging.getLogger(__name__)

MODE_ENV = "EMPTY_BOX_FILTER"
PATH_ENV = "EMPTY_BOX_FILTER_PATH"
THRESHOLD_ENV = "EMPTY_BOX_FILTER_THRESHOLD"

MODE_AUTO = "auto"
MODE_ON = "on"
MODE_OFF = "off"
_MODE_CHOICES = (MODE_AUTO, MODE_ON, MODE_OFF)

#: Filter input size, in the order the training notebook used: (width, height).
INPUT_WIDTH = 64
INPUT_HEIGHT = 96

DEFAULT_THRESHOLD = 0.1
DEFAULT_WEIGHTS = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..", "empty_box_filter.pth"
)

#: Batch size used by the training loop; keeps the forward pass small on CPU.
BATCH_SIZE = 256

#: Safety net: a blurred or out-of-distribution photo can look "empty" to the
#: filter everywhere.  Refuse to filter a whole page rather than return nothing.
MIN_BOXES_FOR_GUARD = 20
MAX_FLAGGED_FRACTION = 0.92

_model: "EmptyBoxNet | None" = None
_parameters = 0
_error: str | None = None
_last_page: dict = {}
_lock = threading.Lock()


# ── Network ──────────────────────────────────────────────────────────────────

def _block(in_ch: int, out_ch: int) -> nn.Sequential:
    return nn.Sequential(
        nn.Conv2d(in_ch, out_ch, 3, padding=1, bias=False),
        nn.BatchNorm2d(out_ch),
        nn.ReLU(),
        nn.MaxPool2d(2),
    )


class EmptyBoxNet(nn.Module):
    """Architecture of ``backend/empty_box_filter.pth`` (60,753 parameters)."""

    def __init__(self) -> None:
        super().__init__()
        self.features = nn.Sequential(
            _block(3, 16), _block(16, 32), _block(32, 64), _block(64, 64)
        )
        # Max pooling: one single dot anywhere must be enough.
        self.head = nn.Sequential(
            nn.AdaptiveMaxPool2d(1),
            nn.Flatten(),
            nn.Dropout(0.2),
            nn.Linear(64, 1),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(self.features(x)).squeeze(1)  # logit


# ── Configuration ────────────────────────────────────────────────────────────

def mode_setting(raw: str | None = None) -> str:
    """Return the configured mode (``auto``, ``on`` or ``off``)."""
    value = (raw if raw is not None else os.getenv(MODE_ENV) or MODE_AUTO).strip().lower()
    if value in _MODE_CHOICES:
        return value
    logger.warning(
        "Unknown %s=%r; valid values are %s. Using %s.",
        MODE_ENV,
        value,
        ", ".join(_MODE_CHOICES),
        MODE_AUTO,
    )
    return MODE_AUTO


def threshold_setting(raw: str | None = None) -> float:
    """Return the empty/character probability threshold."""
    value = os.getenv(THRESHOLD_ENV) if raw is None else raw
    if value is None or str(value).strip() == "":
        return DEFAULT_THRESHOLD
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        logger.warning("Invalid %s=%r; using %s.", THRESHOLD_ENV, value, DEFAULT_THRESHOLD)
        return DEFAULT_THRESHOLD
    if not 0.0 <= parsed <= 1.0:
        logger.warning("Out-of-range %s=%r; using %s.", THRESHOLD_ENV, value, DEFAULT_THRESHOLD)
        return DEFAULT_THRESHOLD
    return parsed


def weights_setting() -> str:
    """Return the configured weights path."""
    value = os.getenv(PATH_ENV)
    if value and value.strip():
        return os.path.abspath(os.path.expanduser(value.strip()))
    return os.path.abspath(DEFAULT_WEIGHTS)


# ── Lifecycle ────────────────────────────────────────────────────────────────

def load(force: bool = False) -> dict:
    """Load the weights once.  Safe to call from every entrypoint.

    Raises ``RuntimeError`` only when ``EMPTY_BOX_FILTER=on`` and the weights
    cannot be used; ``auto`` degrades to "disabled" with a logged warning.
    """
    global _model, _parameters, _error

    with _lock:
        if _model is not None and not force:
            return status()

        _error = None
        mode = mode_setting()
        weights = weights_setting()

        if mode == MODE_OFF:
            _model = None
            _parameters = 0
            logger.info("Empty-box filter disabled by %s=off.", MODE_ENV)
            return status()

        if not os.path.exists(weights):
            message = f"weights not found at {weights}"
            _model = None
            _parameters = 0
            _error = message
            if mode == MODE_ON:
                raise RuntimeError(f"Empty-box filter is required ({MODE_ENV}=on) but {message}.")
            logger.warning("Empty-box filter disabled: %s.", message)
            return status()

        try:
            try:
                state = torch.load(weights, map_location="cpu", weights_only=True)
            except TypeError:  # pragma: no cover - torch < 2.0 has no weights_only
                state = torch.load(weights, map_location="cpu")
            model = EmptyBoxNet()
            model.load_state_dict(state)
            model.eval()
            for parameter in model.parameters():
                parameter.requires_grad_(False)
            _parameters = sum(p.numel() for p in model.parameters())
            _model = model
            _error = None
        except Exception as exc:
            _model = None
            _parameters = 0
            _error = f"{type(exc).__name__}: {exc}"
            if mode == MODE_ON:
                raise RuntimeError(f"Empty-box filter failed to load: {_error}") from exc
            logger.warning("Empty-box filter disabled: %s.", _error)

        return status()


def reset() -> None:
    """Drop the loaded model (used by tests)."""
    global _model, _parameters, _error, _last_page
    with _lock:
        _model = None
        _parameters = 0
        _error = None
        _last_page = {}


def enabled() -> bool:
    return _model is not None


def status() -> dict:
    weights = weights_setting()
    return {
        "enabled": _model is not None,
        "mode": mode_setting(),
        "available": os.path.exists(weights),
        "threshold": threshold_setting(),
        "weights": weights,
        "parameters": _parameters,
        "error": _error,
        "last_page": dict(_last_page),
    }


# ── Cropping ─────────────────────────────────────────────────────────────────

def crop_bounds(box: dict, image_shape: tuple) -> tuple[int, int, int, int] | None:
    """Crop of a detected cell, clamped to the image.

    No padding is added: ``final_boxes`` are ``2 * horizontal_pitch`` wide and
    ``3 * vertical_pitch`` tall, i.e. already the framing the filter was trained
    on (the dataset generator padded a cell by half a pitch on each side).
    """
    height, width = image_shape[:2]
    x, y = int(box["x"]), int(box["y"])
    w, h = int(box["w"]), int(box["h"])
    if w <= 0 or h <= 0:
        return None

    x0 = max(0, x)
    y0 = max(0, y)
    x1 = min(width, x + w)
    y1 = min(height, y + h)
    if x1 - x0 < 4 or y1 - y0 < 4:
        return None
    return x0, y0, x1, y1


def build_patch(img1, img2, img3, box: dict) -> np.ndarray | None:
    """Return the (3, 96, 64) uint8 filter input for one box, or ``None``.

    The resize is PIL bicubic, matching the training notebook's
    ``Image.fromarray(crop).resize((64, 96))``.
    """
    bounds = crop_bounds(box, img1.shape)
    if bounds is None:
        return None
    x0, y0, x1, y1 = bounds
    try:
        return np.stack(
            [
                np.array(
                    Image.fromarray(np.ascontiguousarray(layer[y0:y1, x0:x1])).resize(
                        (INPUT_WIDTH, INPUT_HEIGHT)
                    )
                )
                for layer in (img1, img2, img3)
            ]
        )
    except (ValueError, OSError):  # pragma: no cover - degenerate slice
        return None


# ── Scoring ──────────────────────────────────────────────────────────────────

def score(patches: np.ndarray) -> np.ndarray:
    """Return P(cell holds a character) for an (N, 3, 96, 64) uint8 stack."""
    model = _model
    if model is None:
        raise RuntimeError("empty-box filter is not loaded")

    probabilities = []
    with torch.inference_mode():
        for start in range(0, len(patches), BATCH_SIZE):
            batch = torch.from_numpy(patches[start:start + BATCH_SIZE]).float().div_(255.0)
            probabilities.append(torch.sigmoid(model(batch)).numpy())
    return np.concatenate(probabilities).astype(np.float32, copy=False)


def mask_from_probs(
    probabilities,
    scored_indices,
    n_boxes: int,
    threshold: float = DEFAULT_THRESHOLD,
) -> tuple[np.ndarray | None, dict]:
    """Turn probabilities into a keep mask, applying the whole-page guard.

    Returns ``(keep_mask, stats)``.  ``keep_mask`` is ``None`` when the guard
    trips, meaning "do not filter this page".
    """
    probs = np.asarray(probabilities, dtype=np.float32)
    flagged = probs < float(threshold)
    keep = np.ones(n_boxes, dtype=bool)
    keep[np.asarray(list(scored_indices), dtype=int)] = ~flagged

    stats = {
        "boxes": int(n_boxes),
        "scored": int(len(flagged)),
        "flagged": int(flagged.sum()),
        "guard_tripped": False,
    }
    if stats["scored"] >= MIN_BOXES_FOR_GUARD and flagged.mean() > MAX_FLAGGED_FRACTION:
        stats["guard_tripped"] = True
        return None, stats
    return keep, stats


def select_boxes(boxes, keep) -> list:
    """Return the kept boxes; ``keep is None`` means "no filtering"."""
    if keep is None:
        return list(boxes)
    return [box for box, flag in zip(boxes, keep) if flag]


def keep_mask(img1, img2, img3, boxes) -> np.ndarray | None:
    """Score every box and return a keep mask, or ``None`` when not filtering.

    ``None`` covers three cases: filter disabled/unavailable, no box could be
    cropped, or the page-level guard tripped.  Callers must treat it as
    "keep everything", which is also the pre-filter behaviour.
    """
    global _last_page

    if _model is None or not boxes:
        return None

    patches = []
    scored_indices = []
    for index, box in enumerate(boxes):
        patch = build_patch(img1, img2, img3, box)
        if patch is None:
            continue
        patches.append(patch)
        scored_indices.append(index)

    if not patches:
        return None

    probabilities = score(np.stack(patches))
    keep, stats = mask_from_probs(
        probabilities, scored_indices, len(boxes), threshold_setting()
    )
    if stats["guard_tripped"]:
        logger.warning(
            "Empty-box filter flagged %d/%d boxes; keeping the page unfiltered.",
            stats["flagged"],
            stats["scored"],
        )
    _last_page = stats
    return keep
