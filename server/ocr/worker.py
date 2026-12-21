import json
import math
import os
import sys
from pathlib import Path

import pymupdf as fitz
from PIL import Image
from pix2text import Pix2Text


MAX_PAGES = int(os.getenv("OCR_MAX_PAGES", "200"))
REVIEW_THRESHOLD = 0.75
MAX_IMAGE_DIMENSION = 2400


def save_pdf_page(pdf, page_index, output_dir):
    pixmap = pdf.load_page(page_index).get_pixmap(dpi=144, alpha=False)
    image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
    output_path = output_dir / f"page-{page_index + 1:03d}.jpg"
    image.save(output_path, format="JPEG", quality=82, optimize=True)
    return output_path.name


def save_image_page(input_path, output_dir):
    output_path = output_dir / "page-001.jpg"
    with Image.open(input_path) as source:
        image = source.convert("RGB")
        image.thumbnail((MAX_IMAGE_DIMENSION, MAX_IMAGE_DIMENSION), Image.Resampling.LANCZOS)
        image.save(output_path, format="JPEG", quality=82, optimize=True)
    return output_path.name


def normalize_page(page, page_number, preview_file):
    blocks = []
    markdown_parts = []
    text_parts = []
    scores = []

    for element in sorted(page.elements):
        element_type = getattr(element.type, "name", str(element.type)).lower()
        text = str(element.text or "").strip()
        raw_score = getattr(element, "score", None)
        score = float(raw_score) if raw_score is not None else None
        if score is not None and math.isfinite(score) and 0 <= score <= 1:
            scores.append(score)
        else:
            score = None

        latex = text if element_type == "formula" else ""
        if element_type == "formula":
            markdown_parts.append(f"$$\n{latex}\n$$")
        elif element_type == "title":
            markdown_parts.append(f"## {text}")
            text_parts.append(text)
        elif element_type in ("text", "table"):
            markdown_parts.append(text)
            text_parts.append(text)
        elif element_type == "figure":
            markdown_parts.append("[Figure or diagram; see the original page image]")

        box = getattr(element, "box", None)
        position = [float(value) for value in box] if box is not None else []
        blocks.append(
            {
                "type": element_type,
                "text": text,
                "latex": latex,
                "confidence": score,
                "position": position,
                "needsReview": element_type == "formula" or score is None or score < REVIEW_THRESHOLD,
            }
        )

    return {
        "pageNumber": page_number,
        "previewFile": preview_file,
        "markdown": "\n\n".join(part for part in markdown_parts if part),
        "extractedText": "\n".join(part for part in text_parts if part),
        "confidence": sum(scores) / len(scores) if scores else None,
        "reviewStatus": "needs-review",
        "blocks": blocks,
    }


def create_engine():
    return Pix2Text.from_config(
        total_configs={
            "text_formula": {
                "languages": ("en", "ur"),
                "formula": {
                    "more_processor_configs": {"use_fast": True},
                    "more_model_configs": {"use_merged": False},
                },
            }
        },
        enable_formula=True,
        enable_table=True,
        device="cpu",
    )


def recognize(input_path, output_dir):
    output_dir.mkdir(parents=True, exist_ok=True)
    suffix = input_path.suffix.lower()

    if suffix == ".pdf":
        with fitz.open(input_path) as pdf:
            page_count = len(pdf)
            if page_count == 0:
                raise ValueError("The PDF has no pages.")
            if page_count > MAX_PAGES:
                raise ValueError(f"PDF has {page_count} pages; the local OCR limit is {MAX_PAGES}.")
            engine = create_engine()
            document = engine.recognize_pdf(str(input_path), page_numbers=list(range(page_count)))
            pages = [
                normalize_page(
                    recognized_page,
                    recognized_page.number + 1,
                    save_pdf_page(pdf, recognized_page.number, output_dir),
                )
                for recognized_page in document.pages
            ]
    else:
        engine = create_engine()
        preview_file = save_image_page(input_path, output_dir)
        page = engine.recognize_page(str(input_path), page_number=0, text_contain_formula=True)
        pages = [normalize_page(page, 1, preview_file)]

    return {"provider": "pix2text-local", "pages": pages}


def main():
    if len(sys.argv) != 3:
        raise ValueError("Expected an input file path and an output directory.")
    input_path = Path(sys.argv[1]).resolve(strict=True)
    output_dir = Path(sys.argv[2]).resolve()
    result = recognize(input_path, output_dir)
    print("OCR_RESULT:" + json.dumps(result, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Pix2Text OCR failed: {error}", file=sys.stderr)
        raise SystemExit(1) from error
