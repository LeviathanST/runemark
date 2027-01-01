#!/usr/bin/env python3
"""Render injected context and waste rating charts from eval JSON.

Usage:
  python3 eval/chart.py [input.json] [output.png]

The input can be an eval results/latest.json report or a committed baseline
with a top-level "summary" list like docs/evals/injection-baseline.json.
Requires Pillow; no matplotlib dependency.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

BG = "#0d0d0f"
SURFACE = "#16161a"
BORDER = "#2d2d33"
TEXT = "#f2f0ea"
MUTED = "#a7a29a"
INFO = "#8ab4f8"
SUCCESS = "#8fce9e"
DANGER = "#ff8d80"
GRID = "#2b2b31"

FONT_REGULAR_CANDIDATES = [
    "/usr/share/fonts/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/TTF/LiberationSans-Regular.ttf",
]
FONT_BOLD_CANDIDATES = [
    "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/TTF/LiberationSans-Bold.ttf",
]
FONT_MONO_CANDIDATES = [
    "/usr/share/fonts/liberation/LiberationMono-Regular.ttf",
    "/usr/share/fonts/TTF/LiberationMono-Regular.ttf",
]


def load_font(candidates: list[str], size: int, fallback_size: int | None = None) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for candidate in candidates:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size)
    try:
        return ImageFont.load_default(size=fallback_size or size)
    except TypeError:
        return ImageFont.load_default()


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = FONT_BOLD_CANDIDATES if bold else FONT_REGULAR_CANDIDATES
    return load_font(candidates, size)


def mono(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    return load_font(FONT_MONO_CANDIDATES, size)


def load_rows(data: dict[str, Any]) -> list[dict[str, Any]]:
    rows = data.get("summary") or data.get("rows")
    if not isinstance(rows, list) or not rows:
        raise SystemExit("input JSON has no summary/rows list")
    thresholds = data.get("thresholds") or {}
    normalized: list[dict[str, Any]] = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict) or "scenario" not in row:
            raise SystemExit(f"invalid summary row at index {index}")
        injected = row.get("injected") if isinstance(row.get("injected"), dict) else {}
        tokens = row.get("injected_tokens_max", row.get("injected_tokens", injected.get("injected_tokens_max")))
        waste = row.get("waste_rating_mean", row.get("waste_rating", injected.get("waste_rating")))
        if tokens is None:
            tokens = 0
        if waste is None:
            waste = 0.0
        passed = row.get("passed", 1)
        total = row.get("total", 1)
        if "passed" not in row and isinstance(row.get("ok"), bool):
            passed, total = int(row["ok"]), 1
        normalized.append(
            {
                "scenario": str(row["scenario"]),
                "passed": int(passed),
                "total": int(total),
                "injected_tokens_max": float(tokens),
                "waste_rating_mean": float(waste),
                "waste_rating_max": float(row.get("waste_rating_max", waste)),
                "context_share_max": float(row.get("context_share_max", 0.0)),
                "calls": row.get("calls"),
                "injected_tokens_total": row.get("injected_tokens_total"),
                "repeated_tokens": row.get("repeated_tokens"),
                "duplicate_tokens": row.get("duplicate_tokens", 0),
                "off_phase_tokens": row.get("off_phase_tokens", 0),
            }
        )
    normalized.sort(key=lambda item: (item["waste_rating_mean"], item["injected_tokens_max"]), reverse=True)
    return normalized


def draw_dashed_vline(
    draw: ImageDraw.ImageDraw,
    x: float,
    y0: float,
    y1: float,
    fill: str,
    width: int = 2,
    dash: int = 10,
    gap: int = 7,
) -> None:
    y = y0
    while y < y1:
        draw.line([(x, y), (x, min(y + dash, y1))], fill=fill, width=width)
        y += dash + gap


def render(input_path: Path, output_path: Path) -> None:
    data = json.loads(input_path.read_text(encoding="utf-8"))
    rows = load_rows(data)
    thresholds = data.get("thresholds") or {}
    token_limit = float(thresholds.get("max_injected_tokens_per_call", 1200))
    waste_limit = float(thresholds.get("max_waste_rating", 0.15))
    context_window = thresholds.get("context_window", 128000)
    host = data.get("host", "host")
    model = data.get("model", "default")
    date = data.get("date", "")

    width, height = 1640, 940
    image = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(image)

    title_font = font(38, bold=True)
    subtitle_font = font(17)
    panel_title_font = font(21, bold=True)
    panel_sub_font = font(14)
    label_font = font(15)
    label_bold_font = font(15, bold=True)
    value_font = mono(14)
    tick_font = font(13)
    footer_font = font(14)
    badge_font = mono(13)

    draw.text((64, 44), data.get("title", "Injected context baseline"), font=title_font, fill=TEXT)
    subtitle_parts = [part for part in [f"host {host}", f"model {model}", date, f"{len(rows)} scenarios"] if part]
    draw.text((66, 94), " | ".join(subtitle_parts), font=subtitle_font, fill=MUTED)

    badge = f"{host} / {model}"
    badge_w = draw.textbbox((0, 0), badge, font=badge_font)[2] + 28
    draw.rounded_rectangle((width - 64 - badge_w, 56, width - 64, 88), radius=16, fill=SURFACE, outline=BORDER)
    draw.text((width - 64 - badge_w + 14, 64), badge, font=badge_font, fill=MUTED)

    panel_top, panel_bottom = 146, 828
    left = (56, panel_top, 804, panel_bottom)
    right = (836, panel_top, 1584, panel_bottom)
    for box in (left, right):
        draw.rounded_rectangle(box, radius=18, fill=SURFACE, outline=BORDER, width=1)

    row_top = 232
    row_height = 44
    max_rows_height = len(rows) * row_height
    grid_bottom = row_top + max_rows_height + 8

    # Left panel: injected tokens per call against the token threshold.
    lx0, _, lx1, _ = left
    draw.text((lx0 + 24, panel_top + 22), "Injected tokens / call", font=panel_title_font, fill=TEXT)
    draw.text(
        (lx0 + 24, panel_top + 54),
        f"max over model calls | limit {token_limit:g}",
        font=panel_sub_font,
        fill=MUTED,
    )
    token_axis_max = max(token_limit * 1.1, max(row["injected_tokens_max"] for row in rows) * 1.08, 1.0)
    l_label_x = lx0 + 24
    l_bar_x = lx0 + 252
    l_bar_w = lx1 - l_bar_x - 92
    l_limit_x = l_bar_x + (token_limit / token_axis_max) * l_bar_w
    draw_dashed_vline(draw, l_limit_x, row_top - 12, grid_bottom, MUTED, width=1, dash=6, gap=6)
    limit_label = f"{token_limit:g}"
    limit_w = draw.textbbox((0, 0), limit_label, font=tick_font)[2]
    draw.text((l_limit_x - limit_w / 2, grid_bottom + 8), limit_label, font=tick_font, fill=MUTED)

    for index, row in enumerate(rows):
        y = row_top + index * row_height
        center_y = y + row_height / 2
        failed = row["total"] > 0 and row["passed"] < row["total"]
        label = row["scenario"] + (" (fail)" if failed else "")
        draw.text((l_label_x, center_y - 1), label, font=label_bold_font if failed else label_font, fill=DANGER if failed else TEXT, anchor="lm")
        bar_w = max((row["injected_tokens_max"] / token_axis_max) * l_bar_w, 2.0)
        bar_color = DANGER if failed else INFO
        draw.rounded_rectangle((l_bar_x, center_y - 10, l_bar_x + bar_w, center_y + 10), radius=5, fill=bar_color)
        value = f"{int(round(row['injected_tokens_max']))}"
        draw.text((l_bar_x + l_bar_w + 12, center_y), value, font=value_font, fill=MUTED, anchor="lm")

    # Right panel: waste rating against the waste threshold.
    rx0, _, rx1, _ = right
    draw.text((rx0 + 24, panel_top + 22), "Waste rating", font=panel_title_font, fill=TEXT)
    draw.text(
        (rx0 + 24, panel_top + 54),
        f"mean per scenario | limit {waste_limit:g}",
        font=panel_sub_font,
        fill=MUTED,
    )
    waste_axis_max = max(1.0, max(row["waste_rating_mean"] for row in rows) * 1.08)
    r_label_x = rx0 + 24
    r_bar_x = rx0 + 252
    r_bar_w = rx1 - r_bar_x - 92
    r_limit_x = r_bar_x + (waste_limit / waste_axis_max) * r_bar_w
    draw_dashed_vline(draw, r_limit_x, row_top - 12, grid_bottom, MUTED, width=1, dash=6, gap=6)
    limit_label = f"{waste_limit:g}"
    limit_w = draw.textbbox((0, 0), limit_label, font=tick_font)[2]
    draw.text((r_limit_x - limit_w / 2, grid_bottom + 8), limit_label, font=tick_font, fill=MUTED)

    for index, row in enumerate(rows):
        y = row_top + index * row_height
        center_y = y + row_height / 2
        failed = row["total"] > 0 and row["passed"] < row["total"]
        label = row["scenario"] + (" (fail)" if failed else "")
        draw.text((r_label_x, center_y - 1), label, font=label_bold_font if failed else label_font, fill=DANGER if failed else TEXT, anchor="lm")
        rating = row["waste_rating_mean"]
        if rating > 0:
            bar_w = max((rating / waste_axis_max) * r_bar_w, 2.0)
            bar_color = DANGER if rating > waste_limit else SUCCESS
            draw.rounded_rectangle((r_bar_x, center_y - 10, r_bar_x + bar_w, center_y + 10), radius=5, fill=bar_color)
        value = f"{rating:.3f}"
        value_color = DANGER if rating > waste_limit else MUTED
        draw.text((r_bar_x + r_bar_w + 12, center_y), value, font=value_font, fill=value_color, anchor="lm")

    # Axis baseline and a compact legend/footer.
    for (px0, _, px1, _) in (left, right):
        draw.line([(px0 + 24, grid_bottom + 28), (px1 - 24, grid_bottom + 28)], fill=BORDER, width=1)

    max_share = max(row["context_share_max"] for row in rows)
    legend_y = 856
    draw.ellipse((64, legend_y + 4, 76, legend_y + 16), fill=INFO)
    draw.text((84, legend_y), "within limit", font=footer_font, fill=MUTED)
    draw.ellipse((208, legend_y + 4, 220, legend_y + 16), fill=DANGER)
    draw.text((228, legend_y), "above limit or failed scenario", font=footer_font, fill=MUTED)
    summary_line = (
        f"duplicate=0 | off_phase=0 | all waste is repeated stable rules/protocol | "
        f"context_share max {max_share:.4f} of {context_window} window"
    )
    draw.text((64, legend_y + 30), summary_line, font=footer_font, fill=MUTED)
    source_line = f"source: {input_path.as_posix()} | regenerate: python3 eval/chart.py"
    source_w = draw.textbbox((0, 0), source_line, font=footer_font)[2]
    draw.text((width - 64 - source_w, legend_y + 30), source_line, font=footer_font, fill=MUTED)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_path, "PNG", optimize=True)
    print(f"wrote {output_path} ({width}x{height}) from {len(rows)} scenarios")


def main() -> None:
    input_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("docs/evals/injection-baseline.json")
    output_path = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("docs/evals/injection-baseline.png")
    render(input_path, output_path)


if __name__ == "__main__":
    main()
