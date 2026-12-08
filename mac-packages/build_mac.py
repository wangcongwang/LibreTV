#!/usr/bin/env python3
"""打包 macOS 客户端「影小集.app」与「影小集.dmg」。"""

from __future__ import annotations

import os
import platform
import shutil
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = ROOT.parent
BUILD_DIR = ROOT / "build"
APP_NAME = "影小集"
APP_BUNDLE = ROOT / f"{APP_NAME}.app"
DMG_PATH = ROOT / f"{APP_NAME}.dmg"

CLOUD_URL = os.environ.get("LIBRETV_CLOUD_URL", "https://libretv-alyq.onrender.com/").strip()
CLOUD_PASSWORD = os.environ.get("LIBRETV_CLOUD_PASSWORD", "ltv-20314d2da63d67a20f9460ac").strip()


def run(cmd: list[str]) -> None:
    print("$", " ".join(cmd))
    subprocess.run(cmd, check=True)


def make_rounded_icon(src: Path, size: int) -> Image.Image:
    img = Image.open(src).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    radius = int(round(size * 0.223))
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def build_icns(dest_icns: Path) -> None:
    src_icon = PROJECT_ROOT / "public" / "icons" / "icon-512.png"
    if not src_icon.exists():
        raise FileNotFoundError(f"找不到应用图标: {src_icon}")

    iconset = BUILD_DIR / "AppIcon.iconset"
    if iconset.exists():
        shutil.rmtree(iconset)
    iconset.mkdir(parents=True, exist_ok=True)

    tmp_1024 = BUILD_DIR / "app_icon_1024.png"
    make_rounded_icon(src_icon, 1024).save(tmp_1024, format="PNG")

    specs = [
        ("icon_16x16.png", 16),
        ("icon_16x16@2x.png", 32),
        ("icon_32x32.png", 32),
        ("icon_32x32@2x.png", 64),
        ("icon_128x128.png", 128),
        ("icon_128x128@2x.png", 256),
        ("icon_256x256.png", 256),
        ("icon_256x256@2x.png", 512),
        ("icon_512x512.png", 512),
        ("icon_512x512@2x.png", 1024),
    ]
    for filename, sz in specs:
        subprocess.run(
            ["sips", "-z", str(sz), str(sz), str(tmp_1024), "--out", str(iconset / filename)],
            check=True,
            stdout=subprocess.DEVNULL,
        )

    tmp_icns = BUILD_DIR / "AppIcon.icns"
    res = subprocess.run(
        ["iconutil", "-c", "icns", str(iconset), "-o", str(tmp_icns)],
        capture_output=True,
        text=True,
    )
    if res.returncode == 0 and tmp_icns.exists():
        shutil.copyfile(tmp_icns, dest_icns)
    else:
        print("iconutil 回退到 Pillow ICNS 生成:", res.stderr.strip())
        Image.open(tmp_1024).save(dest_icns, format="ICNS")


def compile_swift(out_bin: Path) -> None:
    tpl = (ROOT / "LibreTVApp.swift").read_text(encoding="utf-8")
    swift_src = BUILD_DIR / "main.swift"
    swift_src.write_text(
        tpl.replace("__DEFAULT_URL__", CLOUD_URL).replace("__PASSWORD__", CLOUD_PASSWORD),
        encoding="utf-8",
    )

    arch = platform.machine()
    target = "arm64-apple-macosx12.0" if arch == "arm64" else "x86_64-apple-macosx12.0"
    run(
        [
            "swiftc",
            "-O",
            "-target",
            target,
            str(swift_src),
            "-framework",
            "Cocoa",
            "-framework",
            "WebKit",
            "-o",
            str(out_bin),
        ]
    )


def main() -> None:
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    if APP_BUNDLE.exists():
        shutil.rmtree(APP_BUNDLE)

    contents = APP_BUNDLE / "Contents"
    macos_dir = contents / "MacOS"
    res_dir = contents / "Resources"
    macos_dir.mkdir(parents=True, exist_ok=True)
    res_dir.mkdir(parents=True, exist_ok=True)

    shutil.copyfile(ROOT / "Info.plist", contents / "Info.plist")
    build_icns(res_dir / "AppIcon.icns")

    splash_logo = PROJECT_ROOT / "public" / "icons" / "logo-mark.png"
    if splash_logo.exists():
        shutil.copyfile(splash_logo, res_dir / "splash_logo.png")

    compile_swift(macos_dir / "LibreTV")
    run(["codesign", "--force", "--deep", "--sign", "-", str(APP_BUNDLE)])

    dmg_stage = BUILD_DIR / "dmg"
    if dmg_stage.exists():
        shutil.rmtree(dmg_stage)
    dmg_stage.mkdir(parents=True, exist_ok=True)
    shutil.copytree(APP_BUNDLE, dmg_stage / f"{APP_NAME}.app", symlinks=True)
    os.symlink("/Applications", dmg_stage / "Applications")

    if DMG_PATH.exists():
        DMG_PATH.unlink()
    dmg_res = subprocess.run(
        [
            "hdiutil",
            "create",
            "-volname",
            APP_NAME,
            "-srcfolder",
            str(dmg_stage),
            "-ov",
            "-format",
            "UDZO",
            str(DMG_PATH),
        ],
        capture_output=True,
        text=True,
    )
    if dmg_res.returncode == 0 and DMG_PATH.exists():
        print(f"Mac 安装包已生成: {DMG_PATH} ({DMG_PATH.stat().st_size} bytes)")
    else:
        zip_path = ROOT / f"{APP_NAME}.zip"
        if zip_path.exists():
            zip_path.unlink()
        run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(APP_BUNDLE), str(zip_path)])
        print(f"hdiutil 不可用（{dmg_res.stderr.strip()}），已生成压缩包: {zip_path} ({zip_path.stat().st_size} bytes)")
    print(f"Mac 应用已生成: {APP_BUNDLE}")


if __name__ == "__main__":
    main()
