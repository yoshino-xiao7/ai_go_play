#!/usr/bin/env python3
"""Offline deterministic linter for Japanese 2D Anime Seedance prompts.

Zero network calls, zero credential reads, zero external dependencies.
Supports Seedance 2.5 Flash, Seedance 2.0 Fast, and Seedance 2.0 Mini.

Usage:
  python check_seedance_prompt.py --model seedance-2.0-fast --duration 5 --prompt-file shot.txt
  python check_seedance_prompt.py --package-json card.json
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[4]
BACKEND_DIR = REPO_ROOT / "backend"
if BACKEND_DIR.is_dir() and str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from manju.seedance_prompt import MODEL_PROFILES, lint_seedance_prompt  # noqa: E402


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--package-json", help="Validate a full seedance_package JSON file")
    parser.add_argument("--prompt-file", help="Path to a UTF-8 Chinese prompt text file")
    parser.add_argument("--model", choices=sorted(MODEL_PROFILES), default="seedance-2.0-fast")
    parser.add_argument("--duration", type=float, default=5.0)
    parser.add_argument("--shot-mode", choices=["single_shot", "multi_beat"], default="single_shot")
    parser.add_argument("--gen-mode", choices=["i2v", "flf2v", "r2v", "extend", "t2v"], default="i2v")
    parser.add_argument("--image-refs", type=int, default=None, help="Declared image reference count")
    parser.add_argument("--video-refs", type=int, default=0, help="Declared video reference count")
    parser.add_argument("--audio-refs", type=int, default=0, help="Declared audio reference count")
    parser.add_argument("--resolution", default=None, help="Target resolution, e.g. 480p or 720p")
    parser.add_argument("--allow-bgm", action="store_true")
    parser.add_argument("--allow-subtitles", action="store_true")
    parser.add_argument("--json", action="store_true", dest="as_json")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.package_json:
        raw = json.loads(Path(args.package_json).read_text(encoding="utf-8"))
        pkg = raw.get("seedance_package", raw)
        report = lint_seedance_prompt(
            prompt_zh=pkg.get("prompt_zh", ""),
            target_model=pkg.get("target_model", "seedance-2.0-fast"),
            duration_sec=float(pkg.get("duration_sec", 5)),
            shot_mode=pkg.get("shot_mode", "single_shot"),
            gen_mode=pkg.get("gen_mode", "i2v"),
            references=pkg.get("references", []),
            allow_bgm=bool(pkg.get("allow_bgm", False)),
            allow_subtitles=bool(pkg.get("allow_subtitles", False)),
            execution_mode=pkg.get("execution_mode", "human_in_the_loop_only"),
            resolution=pkg.get("resolution"),
        )
    else:
        if not args.prompt_file:
            print("ERROR: provide either --package-json or --prompt-file", file=sys.stderr)
            return 2
        prompt_text = Path(args.prompt_file).read_text(encoding="utf-8")
        refs = None
        if args.image_refs is not None or args.video_refs or args.audio_refs:
            refs = []
            for idx in range(1, (args.image_refs or 0) + 1):
                refs.append({"slot": f"@图片{idx}", "media_type": "image", "role": "first_frame" if idx == 1 else "character_identity"})
            for idx in range(1, args.video_refs + 1):
                refs.append({"slot": f"@视频{idx}", "media_type": "video", "role": "motion_ref"})
            for idx in range(1, args.audio_refs + 1):
                refs.append({"slot": f"@音频{idx}", "media_type": "audio", "role": "audio_ref"})
        report = lint_seedance_prompt(
            prompt_zh=prompt_text,
            target_model=args.model,
            duration_sec=args.duration,
            shot_mode=args.shot_mode,
            gen_mode=args.gen_mode,
            references=refs,
            allow_bgm=args.allow_bgm,
            allow_subtitles=args.allow_subtitles,
            resolution=args.resolution,
        )

    if args.as_json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"[{report['status'].upper()}] model={report['target_model']} chars={report['char_count']}")
        for item in report["errors"]:
            print(f"ERROR   {item['code']}: {item['message']}")
        for item in report["warnings"]:
            print(f"WARNING {item['code']}: {item['message']}")
        if not report["errors"] and not report["warnings"]:
            print("PASS 全部离线检查通过，可安全复制至即梦网页端。")
    return 1 if report["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
