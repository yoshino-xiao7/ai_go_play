#!/usr/bin/env python3
"""Offline deterministic linter for Japanese 2D Anime Seedream 5.5 prompts.

Zero network calls, zero credential reads, zero external dependencies.

Usage:
  python check_seedream_prompt.py --task seedance_first_frame --mode i2i --resolution 2K --prompt-file shot.txt
  python check_seedream_prompt.py --package-json card.json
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

from manju.seedream_prompt import (  # noqa: E402
    ASPECT_RATIOS,
    BACKGROUNDS,
    GEN_MODES,
    RESOLUTIONS,
    TASK_TYPES,
    lint_seedream_prompt,
)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--package-json", help="Validate a full seedream_package JSON file")
    parser.add_argument("--prompt-file", help="Path to a UTF-8 Chinese prompt text file")
    parser.add_argument("--task", choices=TASK_TYPES, default="storyboard_keyframe")
    parser.add_argument("--mode", choices=GEN_MODES, default="i2i")
    parser.add_argument("--resolution", choices=RESOLUTIONS, default="2K")
    parser.add_argument("--ratio", choices=ASPECT_RATIOS, default="16:9")
    parser.add_argument("--background", choices=BACKGROUNDS, default="auto")
    parser.add_argument("--refs", type=int, default=None, help="Declared reference image count")
    parser.add_argument("--edit-scope", default="")
    parser.add_argument("--preserve", action="append", default=[])
    parser.add_argument("--allow-text", action="store_true")
    parser.add_argument("--json", action="store_true", dest="as_json")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.package_json:
        raw = json.loads(Path(args.package_json).read_text(encoding="utf-8"))
        pkg = raw.get("seedream_package", raw)
        report = lint_seedream_prompt(
            prompt_zh=pkg.get("prompt_zh", ""),
            model=pkg.get("model", "seedream_5.5"),
            task_type=pkg.get("task_type", "storyboard_keyframe"),
            gen_mode=pkg.get("gen_mode", "i2i"),
            resolution=pkg.get("resolution", "2K"),
            aspect_ratio=pkg.get("aspect_ratio", "16:9"),
            background=pkg.get("background", "auto"),
            references=pkg.get("references", []),
            edit_scope=pkg.get("edit_scope", ""),
            preserve_list=pkg.get("preserve_list", []),
            allow_text=bool(pkg.get("allow_text", False)),
        )
    else:
        if not args.prompt_file:
            print("ERROR: provide either --package-json or --prompt-file", file=sys.stderr)
            return 2
        prompt_text = Path(args.prompt_file).read_text(encoding="utf-8")
        refs = None
        if args.refs is not None:
            refs = [
                {"slot": f"图{i}", "role": "edit_source" if i == 1 and args.task == "local_edit" else "scene_base"}
                for i in range(1, args.refs + 1)
            ]
        report = lint_seedream_prompt(
            prompt_zh=prompt_text,
            task_type=args.task,
            gen_mode=args.mode,
            resolution=args.resolution,
            aspect_ratio=args.ratio,
            background=args.background,
            references=refs,
            edit_scope=args.edit_scope,
            preserve_list=args.preserve,
            allow_text=args.allow_text,
        )

    if args.as_json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"[{report['status'].upper()}] model={report['model']} task={report['task_type']} chars={report['char_count']}")
        for item in report["errors"]:
            print(f"ERROR   {item['code']}: {item['message']}")
        for item in report["warnings"]:
            print(f"WARNING {item['code']}: {item['message']}")
        if not report["errors"] and not report["warnings"]:
            print("PASS Seedream 5.5 离线自检全部通过。")
    return 1 if report["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
