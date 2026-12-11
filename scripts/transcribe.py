"""Transcribe one recording from stdin and emit timestamped JSON."""

import argparse
import io
import json
import os
import sys

from faster_whisper import WhisperModel


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--language", choices=("en", "de"))
    parser.add_argument("--warmup", action="store_true")
    args = parser.parse_args()
    model = WhisperModel(
        os.environ.get("REONIC_WHISPER_MODEL", "base"),
        device="cpu",
        compute_type="int8",
        cpu_threads=min(4, os.cpu_count() or 1),
        local_files_only=not args.warmup,
    )
    if args.warmup:
        return
    audio = io.BytesIO(sys.stdin.buffer.read())
    segments, _ = model.transcribe(
        audio,
        language=args.language,
        vad_filter=True,
        condition_on_previous_text=False,
    )
    result = {
        "segments": [
            {"timeSeconds": round(segment.start, 2), "endSeconds": round(segment.end, 2),
             "speaker": "Unidentified speaker", "text": segment.text.strip()}
            for segment in segments
            if segment.text.strip()
        ]
    }
    print(json.dumps(result, ensure_ascii=True))


if __name__ == "__main__":
    main()
