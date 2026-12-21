import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import worker


class FakePdf:
    def __init__(self, page_count):
        self.page_count = page_count

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def __len__(self):
        return self.page_count


class FakeEngine:
    def recognize_pdf(self, _path, page_numbers):
        return SimpleNamespace(
            pages=[SimpleNamespace(number=number, elements=[]) for number in page_numbers]
        )


class RecognizePdfTests(unittest.TestCase):
    def test_accepts_119_page_pdf(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            output_directory = Path(temporary_directory)
            with patch.object(worker.fitz, "open", return_value=FakePdf(119)):
                with patch.object(worker, "create_engine", return_value=FakeEngine()):
                    with patch.object(
                        worker,
                        "save_pdf_page",
                        side_effect=lambda _pdf, index, _output: f"page-{index + 1:03d}.jpg",
                    ):
                        result = worker.recognize(Path("document.pdf"), output_directory)

        self.assertEqual(len(result["pages"]), 119)

    def test_rejects_pdf_over_200_pages_before_loading_models(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            with patch.object(worker.fitz, "open", return_value=FakePdf(201)):
                with patch.object(worker, "create_engine") as create_engine:
                    with self.assertRaisesRegex(ValueError, "201 pages.*200"):
                        worker.recognize(Path("document.pdf"), Path(temporary_directory))

        create_engine.assert_not_called()


if __name__ == "__main__":
    unittest.main()
