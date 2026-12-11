"""
Tests for the empty-box filter that removes dotless cells before inference.

Run from ``backend/``:

    python -m unittest discover -s tests -v

The checkpoint tests are skipped when ``backend/empty_box_filter.pth`` is not
present.  Everything else runs without weights or images.
"""

from __future__ import annotations

import os
import sys
import unittest

import numpy as np

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from core import empty_box_filter as ebf  # noqa: E402

EXPECTED_PARAMETERS = 60_753


class _EnvMixin:
    """Save and restore the filter's environment variables and global state."""

    ENV_KEYS = (ebf.MODE_ENV, ebf.PATH_ENV, ebf.THRESHOLD_ENV)

    def setUp(self) -> None:
        self._env = {key: os.environ.get(key) for key in self.ENV_KEYS}
        self._model = ebf._model
        self._parameters = ebf._parameters
        self._error = ebf._error

    def tearDown(self) -> None:
        for key, value in self._env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        ebf._model = self._model
        ebf._parameters = self._parameters
        ebf._error = self._error


# ── Architecture ─────────────────────────────────────────────────────────────

class ArchitectureTest(unittest.TestCase):
    def test_parameter_count_matches_notebook(self):
        model = ebf.EmptyBoxNet()
        self.assertEqual(sum(p.numel() for p in model.parameters()), EXPECTED_PARAMETERS)

    def test_forward_returns_one_logit_per_sample(self):
        model = ebf.EmptyBoxNet().eval()
        with ebf.torch.inference_mode():
            out = model(ebf.torch.zeros(3, 3, ebf.INPUT_HEIGHT, ebf.INPUT_WIDTH))
        self.assertEqual(tuple(out.shape), (3,))

    @unittest.skipUnless(os.path.exists(ebf.DEFAULT_WEIGHTS), "checkpoint not present")
    def test_checkpoint_loads_strictly(self):
        state = ebf.torch.load(ebf.DEFAULT_WEIGHTS, map_location="cpu", weights_only=True)
        model = ebf.EmptyBoxNet()
        model.load_state_dict(state)  # raises if keys/shapes disagree
        self.assertEqual(sum(p.numel() for p in model.parameters()), EXPECTED_PARAMETERS)

    @unittest.skipUnless(os.path.exists(ebf.DEFAULT_WEIGHTS), "checkpoint not present")
    def test_scores_are_probabilities_and_batch_size_independent(self):
        ebf.load(force=True)
        self.assertTrue(ebf.enabled(), ebf.status())
        rng = np.random.default_rng(0)
        patches = rng.integers(0, 256, (BATCH := ebf.BATCH_SIZE + 17, 3, ebf.INPUT_HEIGHT, ebf.INPUT_WIDTH), dtype=np.uint8)
        scores = ebf.score(patches)
        self.assertEqual(scores.shape, (BATCH,))
        self.assertTrue(np.all(scores >= 0.0) and np.all(scores <= 1.0))
        np.testing.assert_allclose(scores[:5], ebf.score(patches[:5]), rtol=0, atol=1e-6)


# ── Cropping geometry ────────────────────────────────────────────────────────

class CropGeometryTest(unittest.TestCase):
    def test_crop_is_the_detected_box(self):
        # Decoder boxes are already 2*pitch x 3*pitch, i.e. the training framing.
        box = {"x": 100, "y": 100, "w": 40, "h": 60}
        self.assertEqual(ebf.crop_bounds(box, (500, 500, 3)), (100, 100, 140, 160))

    def test_clamped_at_image_edges(self):
        self.assertEqual(
            ebf.crop_bounds({"x": 0, "y": 0, "w": 40, "h": 60}, (500, 500)),
            (0, 0, 40, 60),
        )
        self.assertEqual(
            ebf.crop_bounds({"x": 460, "y": 440, "w": 40, "h": 60}, (500, 500)),
            (460, 440, 500, 500),
        )

    def test_degenerate_boxes_are_rejected(self):
        self.assertIsNone(ebf.crop_bounds({"x": 10, "y": 10, "w": 0, "h": 20}, (100, 100)))
        self.assertIsNone(ebf.crop_bounds({"x": 10, "y": 10, "w": 20, "h": -5}, (100, 100)))
        self.assertIsNone(ebf.crop_bounds({"x": 50, "y": 50, "w": 1, "h": 1}, (100, 100)))

    def test_build_patch_shape_and_channels(self):
        layers = [np.arange(100 * 100, dtype=np.uint8).reshape(100, 100) for _ in range(3)]
        patch = ebf.build_patch(*layers, {"x": 40, "y": 40, "w": 20, "h": 30})
        self.assertEqual(patch.shape, (3, ebf.INPUT_HEIGHT, ebf.INPUT_WIDTH))
        self.assertEqual(patch.dtype, np.uint8)

    def test_build_patch_skips_broken_boxes(self):
        layers = [np.zeros((50, 50), dtype=np.uint8) for _ in range(3)]
        self.assertIsNone(ebf.build_patch(*layers, {"x": 0, "y": 0, "w": 0, "h": 10}))


class ReferenceParityTest(unittest.TestCase):
    """The runtime crop must be byte-identical to the training notebook's."""

    def test_patch_matches_notebook_resize(self):
        from PIL import Image

        rng = np.random.default_rng(7)
        layers = [rng.integers(0, 256, (120, 160), dtype=np.uint8) for _ in range(3)]
        box = {"x": 20, "y": 30, "w": 40, "h": 60}

        patch = ebf.build_patch(*layers, box)
        expected = np.stack(
            [
                np.array(
                    Image.fromarray(layer[30:90, 20:60]).resize(
                        (ebf.INPUT_WIDTH, ebf.INPUT_HEIGHT)
                    )
                )
                for layer in layers
            ]
        )
        np.testing.assert_array_equal(patch, expected)


# ── Masking ──────────────────────────────────────────────────────────────────

class MaskTest(unittest.TestCase):
    def test_low_probability_rows_are_dropped_and_order_is_kept(self):
        keep, stats = ebf.mask_from_probs([0.05, 0.9, 0.5], [0, 1, 2], 4, 0.1)
        self.assertEqual(keep.tolist(), [False, True, True, True])
        self.assertEqual(stats["flagged"], 1)
        self.assertFalse(stats["guard_tripped"])

    def test_threshold_is_strict(self):
        keep, _ = ebf.mask_from_probs([0.1], [0], 1, 0.1)
        self.assertTrue(keep[0])

    def test_unscored_boxes_are_kept(self):
        keep, stats = ebf.mask_from_probs([0.02, 0.98], [1, 3], 4, 0.1)
        self.assertEqual(keep.tolist(), [True, False, True, True])
        self.assertEqual(stats["scored"], 2)

    def test_page_guard_refuses_to_empty_a_whole_page(self):
        probs = [0.001] * ebf.MIN_BOXES_FOR_GUARD
        keep, stats = ebf.mask_from_probs(probs, range(len(probs)), len(probs), 0.1)
        self.assertIsNone(keep)
        self.assertTrue(stats["guard_tripped"])

    def test_page_guard_allows_small_pages(self):
        keep, stats = ebf.mask_from_probs([0.001, 0.001], [0, 1], 2, 0.1)
        self.assertEqual(keep.tolist(), [False, False])
        self.assertFalse(stats["guard_tripped"])

    def test_page_guard_allows_mostly_text_pages(self):
        probs = [0.001] * 10 + [0.99] * 20
        keep, stats = ebf.mask_from_probs(probs, range(len(probs)), len(probs), 0.1)
        self.assertIsNotNone(keep)
        self.assertFalse(stats["guard_tripped"])
        self.assertEqual(int((~keep).sum()), 10)

    def test_select_boxes_drops_flagged_cells_and_keeps_order(self):
        boxes = [{"x": i} for i in range(4)]
        keep = np.array([True, False, True, False])
        self.assertEqual(ebf.select_boxes(boxes, keep), [{"x": 0}, {"x": 2}])

    def test_select_boxes_without_filter_keeps_everything(self):
        boxes = [{"x": 0}, {"x": 1}]
        selected = ebf.select_boxes(boxes, None)
        self.assertEqual(selected, boxes)
        self.assertIsNot(selected, boxes)


# ── keep_mask integration with a stubbed scorer ─────────────────────────────

class KeepMaskTest(_EnvMixin, unittest.TestCase):
    def setUp(self) -> None:
        super().setUp()
        self._build_patch = ebf.build_patch
        self._score = ebf.score
        ebf._model = object()  # pretend weights are loaded

    def tearDown(self) -> None:
        ebf.build_patch = self._build_patch
        ebf.score = self._score
        super().tearDown()

    def _boxes(self, n):
        return [{"x": i * 10, "y": 0, "w": 10, "h": 20} for i in range(n)]

    def test_disabled_filter_keeps_everything(self):
        ebf._model = None
        self.assertIsNone(ebf.keep_mask(None, None, None, self._boxes(3)))

    def test_flagged_boxes_get_a_false_keep_flag(self):
        ebf.build_patch = lambda *args: np.zeros((3, ebf.INPUT_HEIGHT, ebf.INPUT_WIDTH), np.uint8)
        ebf.score = lambda patches: np.array([0.9, 0.02, 0.8])
        keep = ebf.keep_mask(None, None, None, self._boxes(3))
        self.assertEqual(keep.tolist(), [True, False, True])

    def test_no_usable_boxes_means_no_filtering(self):
        ebf.build_patch = lambda *args: None
        ebf.score = lambda patches: np.array([])
        self.assertIsNone(ebf.keep_mask(None, None, None, self._boxes(3)))

    def test_guard_result_is_not_applied(self):
        ebf.build_patch = lambda *args: np.zeros((3, ebf.INPUT_HEIGHT, ebf.INPUT_WIDTH), np.uint8)
        ebf.score = lambda patches: np.full(len(patches), 0.001)
        self.assertIsNone(ebf.keep_mask(None, None, None, self._boxes(ebf.MIN_BOXES_FOR_GUARD + 5)))


# ── Processor integration ───────────────────────────────────────────────────

class ProcessorIntegrationTest(unittest.TestCase):
    """Flagged boxes must not reach the decoder, the cache or the overlay."""

    def setUp(self) -> None:
        from core import processor

        self.processor = processor
        self._cache = dict(processor._last_inference_cache)

    def tearDown(self) -> None:
        self.processor._last_inference_cache.update(self._cache)

    def test_flagged_boxes_are_dropped_before_inference(self):
        from unittest import mock

        import torch
        import torch.nn as nn

        class AllDots(nn.Module):
            def forward(self, x):
                return x.mean(dim=(1, 2, 3)).unsqueeze(1).expand(-1, 6)

        height, width = 200, 400
        layers = [np.full((height, width), 200, np.uint8) for _ in range(3)]
        boxes = [{"x": x, "y": 60, "w": 40, "h": 60} for x in (40, 90, 160)]
        keep = np.array([True, False, True], dtype=bool)

        with mock.patch.object(
            self.processor.empty_box_filter, "keep_mask", return_value=keep
        ) as keep_mask:
            braille, _, overlay = self.processor.get_braille_text_content_ultra_fast(
                *layers,
                boxes,
                AllDots(),
                torch.device("cpu"),
                np.zeros((height, width, 3), np.uint8),
                nv_dist=20,
                h_period=50,
                line_gap=200,
                language="raw",
            )

        keep_mask.assert_called_once()
        self.assertEqual(len(keep_mask.call_args.args[3]), 3)

        decoded = self.processor._last_inference_cache["decoded_items"]
        self.assertEqual([item["x"] for item in decoded], [40, 160])
        self.assertNotIn(90, [item["x"] for item in decoded])
        self.assertEqual(braille.count("\u283f"), 2)
        self.assertTrue(overlay.startswith("data:image/jpeg;base64,"))


# ── Configuration and lifecycle ──────────────────────────────────────────────

class ConfigTest(_EnvMixin, unittest.TestCase):
    def test_mode_values(self):
        self.assertEqual(ebf.mode_setting("auto"), ebf.MODE_AUTO)
        self.assertEqual(ebf.mode_setting(" ON "), ebf.MODE_ON)
        self.assertEqual(ebf.mode_setting("off"), ebf.MODE_OFF)
        self.assertEqual(ebf.mode_setting("nonsense"), ebf.MODE_AUTO)

    def test_mode_reads_environment(self):
        os.environ[ebf.MODE_ENV] = "off"
        self.assertEqual(ebf.mode_setting(), ebf.MODE_OFF)

    def test_threshold_values(self):
        self.assertEqual(ebf.threshold_setting(None), ebf.DEFAULT_THRESHOLD)
        self.assertEqual(ebf.threshold_setting(""), ebf.DEFAULT_THRESHOLD)
        self.assertEqual(ebf.threshold_setting("0.25"), 0.25)
        self.assertEqual(ebf.threshold_setting("0"), 0.0)
        self.assertEqual(ebf.threshold_setting("1"), 1.0)
        self.assertEqual(ebf.threshold_setting("oops"), ebf.DEFAULT_THRESHOLD)
        self.assertEqual(ebf.threshold_setting("-0.5"), ebf.DEFAULT_THRESHOLD)
        self.assertEqual(ebf.threshold_setting("7"), ebf.DEFAULT_THRESHOLD)

    def test_threshold_reads_environment(self):
        os.environ[ebf.THRESHOLD_ENV] = "0.05"
        self.assertEqual(ebf.threshold_setting(), 0.05)

    def test_weights_path_default_and_override(self):
        self.assertTrue(ebf.weights_setting().endswith("empty_box_filter.pth"))
        os.environ[ebf.PATH_ENV] = os.path.join("some", "dir", "filter.pth")
        self.assertTrue(ebf.weights_setting().endswith(os.path.join("some", "dir", "filter.pth")))


class LifecycleTest(_EnvMixin, unittest.TestCase):
    def test_off_mode_never_loads(self):
        os.environ[ebf.MODE_ENV] = "off"
        state = ebf.load(force=True)
        self.assertFalse(state["enabled"])
        self.assertIsNone(state["error"])
        self.assertIsNone(ebf._model)

    def test_auto_mode_missing_weights_disables_filter(self):
        os.environ[ebf.MODE_ENV] = "auto"
        os.environ[ebf.PATH_ENV] = os.path.join(BACKEND_DIR, "does_not_exist.pth")
        state = ebf.load(force=True)
        self.assertFalse(state["enabled"])
        self.assertIn("not found", state["error"])
        self.assertIsNone(ebf.keep_mask(None, None, None, [{"x": 0, "y": 0, "w": 10, "h": 10}]))

    def test_on_mode_missing_weights_fails_startup(self):
        os.environ[ebf.MODE_ENV] = "on"
        os.environ[ebf.PATH_ENV] = os.path.join(BACKEND_DIR, "does_not_exist.pth")
        with self.assertRaises(RuntimeError):
            ebf.load(force=True)

    @unittest.skipUnless(os.path.exists(ebf.DEFAULT_WEIGHTS), "checkpoint not present")
    def test_auto_mode_loads_real_weights(self):
        os.environ.pop(ebf.MODE_ENV, None)
        os.environ.pop(ebf.PATH_ENV, None)
        state = ebf.load(force=True)
        self.assertTrue(state["enabled"], state)
        self.assertEqual(state["parameters"], EXPECTED_PARAMETERS)
        self.assertEqual(state["threshold"], ebf.DEFAULT_THRESHOLD)
        self.assertIsNone(state["error"])

    def test_status_shape(self):
        state = ebf.status()
        for key in ("enabled", "mode", "available", "threshold", "weights", "parameters", "error", "last_page"):
            self.assertIn(key, state)


if __name__ == "__main__":
    unittest.main()
