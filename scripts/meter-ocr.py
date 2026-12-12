"""Read a meter image from stdin and return literal OCR lines as JSON."""
import contextlib
import io
import json
import os
import re
import sys

os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")
os.environ.setdefault("PADDLE_PDX_MODEL_SOURCE", "bos")

def main():
    with contextlib.redirect_stdout(sys.stderr):
        import truststore
        truststore.inject_into_ssl()
        import numpy as np
        from PIL import Image, ImageOps
        from paddleocr import PaddleOCR

        image = ImageOps.exif_transpose(Image.open(io.BytesIO(sys.stdin.buffer.read()))).convert("RGB")
        ocr = PaddleOCR(
            text_detection_model_name="PP-OCRv6_small_det",
            text_recognition_model_name="PP-OCRv6_small_rec",
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            enable_mkldnn=False,
            device="cpu",
        )
        result = next(iter(ocr.predict(np.asarray(image)[:, :, ::-1])), {})

    segments = []
    for text, score, box in zip(result.get("rec_texts", []), result.get("rec_scores", []), result.get("rec_boxes", [])):
        left, top, right, bottom = map(float, box)
        segments.append((left, right, (top + bottom) / 2, max(1, bottom - top), text, float(score)))
    segments.sort()
    lines = [{"text": text, "score": score} for _, _, _, _, text, score in segments]
    for i, (_, right, mid, height, text, score) in enumerate(segments):
        for left, _, next_mid, next_height, next_text, next_score in segments[i + 1:]:
            if left - right > 4 * height:
                break
            if left >= right - height / 3 and abs(mid - next_mid) < min(height, next_height) / 2:
                lines.append({"text": text + " " + next_text, "score": min(score, next_score)})
                break
    # Some displays put a small register above larger digits. Require a unit for
    # that layout and reject a match when another register is closer to the value.
    registers = [segment for segment in segments if re.fullmatch(r"\s*\d\s*\.\s*\d\s*\.\s*\d\s*", segment[4])]
    for start, end, mid, height, text, score in registers:
        for left, right, value_mid, value_height, value, confidence in segments:
            if not re.fullmatch(r"\s*\d+(?:[.,]\d+)?\s*kWh\s*", value, re.IGNORECASE):
                continue
            gap = value_mid - mid
            if not (0 < gap <= 2 * max(height, value_height) and left <= end + 2 * height and right >= start - 2 * height):
                continue
            if any(other != text and abs(value_mid - other_mid) <= gap for _, _, other_mid, _, other, _ in registers):
                continue
            lines.append({"text": text + " " + value, "score": min(score, confidence)})
    print(json.dumps(lines))

if __name__ == "__main__":
    main()
