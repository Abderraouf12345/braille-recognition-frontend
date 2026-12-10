"""
Tests for the optional Liblouis back-translation adapter.

Run from ``backend/``:

    python -m unittest discover -s tests -v

The routing/normalisation tests run everywhere. The integration tests are
skipped unless the native liblouis library and tables are installed (for
example inside the Docker image, or on Windows with ``LIBLOUIS_DLL_DIR`` and
``LOUIS_TABLEPATH`` pointing at a liblouis release).
"""

from __future__ import annotations

import os
import platform
import sys
import tarfile
import unittest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from core import liblouis_translator as lt  # noqa: E402
from core import liblouis_vendor as lv  # noqa: E402
from core import translator as tr  # noqa: E402


class FakeLouis:
    """Small stand-in for the ctypes bindings, used by the unit tests."""

    def __init__(self, fail_marker: str = "\u28ff"):
        self.fail_marker = fail_marker

    def version(self):
        return "fake-3.40.0"

    def checkTable(self, tables):
        return None

    def backTranslateString(self, tables, text):
        if self.fail_marker and self.fail_marker in text:
            raise RuntimeError("simulated liblouis failure")
        return f"[{text}]"


class AdapterIsolation(unittest.TestCase):
    """Install a fake bindings module and restore global state afterwards."""

    def setUp(self):
        self._saved = (
            lt._louis,
            lt._import_error,
            lt._tables_checked,
            lt._library_source,
            lt._vendor_directory,
            os.environ.get(lt.ENGINE_ENV),
        )
        lt._louis = FakeLouis()
        lt._import_error = None
        lt._tables_checked = {}
        lt._library_source = None
        lt._vendor_directory = None
        os.environ[lt.ENGINE_ENV] = "auto"

    def tearDown(self):
        louis, error, checked, source, vendor, engine = self._saved
        lt._louis = louis
        lt._import_error = error
        lt._tables_checked = checked
        lt._library_source = source
        lt._vendor_directory = vendor
        if engine is None:
            os.environ.pop(lt.ENGINE_ENV, None)
        else:
            os.environ[lt.ENGINE_ENV] = engine


class NormalizationTests(unittest.TestCase):
    def test_preserves_single_blank_cell(self):
        self.assertEqual(lt.normalize_braille_line("\u2813\u2811\u2800\u2813"), "\u2813\u2811\u2800\u2813")

    def test_collapses_runs_of_blank_cells(self):
        self.assertEqual(lt.normalize_braille_line("\u2800\u2800\u2813\u2800\u2800\u2800\u2811\u2800"), "\u2813\u2800\u2811")

    def test_converts_ascii_whitespace(self):
        self.assertEqual(lt.normalize_braille_line("  \u2813\t\u2811 "), "\u2813\u2800\u2811")

    def test_blank_lines_become_empty(self):
        self.assertEqual(lt.normalize_braille_line("\u2800\u2800\u2800"), "")
        self.assertEqual(lt.normalize_braille_line("   "), "")
        self.assertEqual(lt.normalize_braille_line(""), "")


class EngineSelectionTests(AdapterIsolation):
    def test_auto_uses_fake_liblouis(self):
        self.assertEqual(lt.engine_setting(), "auto")
        self.assertEqual(lt.engine_name(), "liblouis")

    def test_legacy_switch_disables_liblouis(self):
        os.environ[lt.ENGINE_ENV] = "legacy"
        self.assertEqual(lt.engine_name(), "legacy")
        self.assertIsNone(lt.back_translate_lines("\u2813", "english_g1"))

    def test_invalid_setting_defaults_to_auto(self):
        os.environ[lt.ENGINE_ENV] = "not-a-real-engine"
        self.assertEqual(lt.engine_setting(), "auto")
        self.assertEqual(lt.engine_name(), "liblouis")

    def test_status_snapshot(self):
        status = lt.check_tables_snapshot()
        self.assertEqual(status["engine"], "liblouis")
        self.assertTrue(status["liblouis_available"])
        self.assertEqual(status["liblouis_version"], "fake-3.40.0")
        self.assertIn("liblouis_source", status)
        self.assertIn("vendor_error", status)
        self.assertIn("english_g2", status["tables"])
        self.assertEqual(status["tables"]["english_g2"]["files"], ["unicode.dis", "en-ueb-g2.ctb"])


class LiblouisLineTests(AdapterIsolation):
    def test_translates_each_line_and_preserves_blank_lines(self):
        braille = "\u2800\u2800\u2813\u2811\u2800\u2800\n\n\u2813"
        result = lt.back_translate_lines(braille, "english_g1")
        self.assertEqual(result, ["[\u2813\u2811]", "", "[\u2813]"])

    def test_line_failure_is_reported_per_line(self):
        result = lt.back_translate_lines("\u28ff\n\u2813", "english_g1")
        self.assertEqual(result[0], None)
        self.assertEqual(result[1], "[\u2813]")

    def test_document_falls_back_if_any_line_fails(self):
        self.assertIsNone(lt.back_translate("\u28ff\n\u2813", "english_g1"))

    def test_unknown_language_has_no_tables(self):
        self.assertIsNone(lt.tables_for("klingon"))
        self.assertIsNone(lt.back_translate_lines("\u2813", "klingon"))

    def test_failed_startup_table_is_skipped_without_calling_liblouis(self):
        lt._tables_checked["english_g1"] = False
        self.assertIsNone(lt.back_translate_lines("\u2813", "english_g1"))


class TranslatorRoutingTests(AdapterIsolation):
    def test_full_text_uses_liblouis(self):
        self.assertEqual(tr.translate_only("\u2813\u2811\u2807\u2807\u2815", "english_g1"), "[\u2813\u2811\u2807\u2807\u2815]")

    def test_single_cell_uses_legacy_labels(self):
        self.assertEqual(tr.translate_only("\u2813", "english_g1"), "h")

    def test_legacy_engine_uses_dictionaries(self):
        os.environ[lt.ENGINE_ENV] = "legacy"
        self.assertEqual(tr.translate_only("\u2813\u2811\u2807\u2807\u2815", "english_g1"), "hello")

    def test_failed_liblouis_line_uses_legacy_fallback(self):
        # The fake fails on the first line, so that line is decoded by the
        # legacy dictionary while the second line keeps the liblouis output.
        result = tr.translate_only("\u28ff\n\u2813", "english_g1")
        expected_first = tr._legacy_translate("\u28ff", "english_g1")
        self.assertEqual(result, f"{expected_first}\n[\u2813]")

    def test_unknown_language_falls_back_to_arabic(self):
        os.environ[lt.ENGINE_ENV] = "legacy"
        self.assertEqual(tr.translate_only("\u2801\u2803", "klingon"), "\u0627\u0628")

    def test_raw_mode_is_untouched(self):
        self.assertEqual(tr.translate_only("\u2813", "raw"), "\u2813")

    def test_grade2_keys_use_liblouis(self):
        for language in ("arabic_g2", "french_g2"):
            self.assertEqual(
                tr.translate_only("\u2803\u2815", language),
                "[\u2803\u2815]",
                language,
            )

    def test_grade2_legacy_fallback_uses_base_language(self):
        os.environ[lt.ENGINE_ENV] = "legacy"
        for grade2, base in (("arabic_g2", "arabic"), ("french_g2", "french")):
            expected = tr.translate_only("\u2803\u2815", base)
            self.assertEqual(tr.translate_only("\u2803\u2815", grade2), expected, grade2)

    def test_ui_languages_map_to_the_expected_engine(self):
        # Mirrors the `<select>` in frontend/app/page.tsx.
        for language in (
            "arabic",
            "arabic_g2",
            "french",
            "french_g2",
            "english_g1",
            "english_g2",
            "russian",
        ):
            self.assertIn(language, tr.SUPPORTED_LANGUAGES, language)
            self.assertIsNotNone(lt.tables_for(language), language)
        for language in ("chinese", "shuangpin", "raw"):
            self.assertIn(language, tr.SUPPORTED_LANGUAGES, language)
            self.assertIsNone(lt.tables_for(language), language)

    def test_translate_results_contract(self):
        self.assertEqual(
            tr.translate_results("\u282e\u2800\u2809\u2801\u281e", "english_g2"),
            ("[\u282e\u2800\u2809\u2801\u281e]", ""),
        )

    def test_blank_document(self):
        self.assertEqual(tr.translate_only("\u2800\u2800\u2800", "english_g1"), "")


class LiblouisIntegrationTests(unittest.TestCase):
    """Real table tests; skipped when liblouis is not installed."""

    @classmethod
    def setUpClass(cls):
        cls._saved_engine = os.environ.get(lt.ENGINE_ENV)
        cls._saved_checked = lt._tables_checked
        os.environ[lt.ENGINE_ENV] = "auto"

        if not lt.is_available():
            raise unittest.SkipTest(f"liblouis is not available ({lt.import_error()})")

        checked = lt.check_tables()
        missing = [name for name, ok in checked.items() if not ok]
        if missing:
            raise unittest.SkipTest(f"liblouis tables failed to load: {missing}")

        cls.louis = lt._get_louis()

    @classmethod
    def tearDownClass(cls):
        if cls._saved_engine is None:
            os.environ.pop(lt.ENGINE_ENV, None)
        else:
            os.environ[lt.ENGINE_ENV] = cls._saved_engine
        lt._tables_checked = cls._saved_checked

    def _assert_round_trip(self, language, text):
        tables = lt.tables_for(language)
        self.assertIsNotNone(tables, language)
        braille = self.louis.translateString(tables, text)
        self.assertTrue(
            all(0x2800 <= ord(char) <= 0x28FF for char in braille if char not in "\n "),
            f"{language}: forward translation was not Unicode Braille: {braille!r}",
        )
        result = lt.back_translate(braille, language)
        self.assertIsNotNone(result, language)
        self.assertEqual(" ".join(result.split()), " ".join(text.split()), language)

    def test_english_grade1_round_trip(self):
        self._assert_round_trip("english_g1", "hello world")

    def test_english_grade2_round_trip(self):
        self._assert_round_trip("english_g2", "the cat")

    def test_french_round_trip(self):
        self._assert_round_trip("french", "bonjour le monde")

    def test_russian_round_trip(self):
        self._assert_round_trip("russian", "\u043f\u0440\u0438\u0432\u0435\u0442 \u043c\u0438\u0440")

    def test_arabic_round_trip(self):
        self._assert_round_trip("arabic", "\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645")

    def test_arabic_grade2_round_trip(self):
        self._assert_round_trip("arabic_g2", "\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645")

    def test_french_grade2_round_trip(self):
        self._assert_round_trip("french_g2", "les \u00e9l\u00e8ves sont dans la classe")

    def test_grade2_tables_are_contracted(self):
        # Guards the new UI option: if it ever pointed at the base table the
        # "Grade 2" entry would silently behave like Grade 1.
        for base, grade2, text in (
            ("french", "french_g2", "bonjour le monde"),
            ("arabic", "arabic_g2", "\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645"),
        ):
            plain = self.louis.translateString(lt.tables_for(base), text)
            contracted = self.louis.translateString(lt.tables_for(grade2), text)
            self.assertLess(len(contracted), len(plain), grade2)

    def test_grade2_tables_still_decode_grade1_braille(self):
        # Both grade-2 tables include their grade-1 base, so selecting the new
        # option must not break pages that were written uncontracted.
        for base, grade2, text in (
            ("french", "french_g2", "bonjour le monde"),
            ("arabic", "arabic_g2", "\u0645\u0631\u062d\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645"),
        ):
            braille = self.louis.translateString(lt.tables_for(base), text)
            result = lt.back_translate(braille, grade2)
            self.assertIsNotNone(result, grade2)
            self.assertEqual(" ".join(result.split()), " ".join(text.split()), grade2)

    def test_known_ueb_cells(self):
        self.assertEqual(lt.back_translate("\u2813\u2811\u2807\u2807\u2815", "english_g1"), "hello")
        self.assertEqual(lt.back_translate("\u282e", "english_g2"), "the")
        self.assertEqual(lt.back_translate("\u2820\u2813", "english_g1"), "H")
        self.assertEqual(lt.back_translate("\u283c\u2801\u2803", "english_g1"), "12")

    def test_known_arabic_cell(self):
        self.assertEqual(lt.back_translate("\u2801", "arabic"), "\u0627")

    def test_extra_blank_cells_collapse_to_one_space(self):
        self.assertEqual(
            lt.back_translate("\u2813\u2811\u2800\u2800\u2807\u2807\u2815", "english_g1"),
            "he llo",
        )


class VendoredBundleTests(unittest.TestCase):
    """The Gradio-SDK fallback ships a pinned liblouis archive."""

    def test_archive_is_present_for_the_pinned_version(self):
        self.assertTrue(os.path.isfile(lv.archive_path()), lv.archive_path())
        self.assertEqual(lv.VERSION, "3.40.0")
        self.assertIn("3.40.0", os.path.basename(lv.archive_path()))

    def test_archive_contains_runtime_bindings_license_and_tables(self):
        with tarfile.open(lv.archive_path(), "r:gz") as bundle:
            names = {member.name.lstrip("./") for member in bundle.getmembers()}
        for required in (
            f"lib/{lv.LIBRARY_FILE}",
            "python/louis/__init__.py",
            "COPYING.LESSER",
            "SOURCE.txt",
            "tables/unicode.dis",
        ):
            self.assertIn(required, names)
        for tables in lt._DEFAULT_TABLES.values():
            for table in tables:
                self.assertIn(f"tables/{table}", names)

    def test_bindings_request_the_preloaded_soname(self):
        with tarfile.open(lv.archive_path(), "r:gz") as bundle:
            data = bundle.extractfile("./python/louis/__init__.py").read()
        self.assertIn(f'"{lv.LIBRARY_SONAME}"', data.decode("utf-8"))

    def test_supported_matches_the_current_platform(self):
        expected = (
            sys.platform.startswith("linux")
            and platform.machine().lower() in {"x86_64", "amd64"}
        )
        self.assertEqual(lv.supported(), expected)

    def test_vendor_directory_can_be_overridden(self):
        previous = os.environ.get("LIBLOUIS_VENDOR_DIR")
        try:
            os.environ["LIBLOUIS_VENDOR_DIR"] = "~/custom-liblouis"
            self.assertEqual(
                lv.target_directory(),
                os.path.abspath(os.path.expanduser("~/custom-liblouis")),
            )
        finally:
            if previous is None:
                os.environ.pop("LIBLOUIS_VENDOR_DIR", None)
            else:
                os.environ["LIBLOUIS_VENDOR_DIR"] = previous


if __name__ == "__main__":
    unittest.main()
