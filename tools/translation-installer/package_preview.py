"""Assemble an allowlisted source-only portable preview. Never overwrite output."""
import argparse
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
MODULES = ("__init__", "adapter", "archive", "capture", "cli", "fixture", "font", "gui",
           "packs", "session", "theme", "transactions")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    package = out / "eigetsu_installer"
    package.mkdir()
    for name in MODULES:
        shutil.copyfile(ROOT / "eigetsu_installer" / (name + ".py"), package / (name + ".py"))
    (package / "theme").mkdir()
    tokens = ROOT / "eigetsu_installer" / "theme" / "tokens.css"
    if not tokens.is_file():
        tokens = ROOT.parents[1] / "website" / "shared" / "theme" / "tokens.css"
    shutil.copyfile(tokens, package / "theme" / "tokens.css")
    moon = ROOT / "eigetsu_installer" / "theme" / "moon.svg"
    if not moon.is_file():
        moon = tokens.with_name("moon.svg")
    shutil.copyfile(moon, package / "theme" / "moon.svg")
    for name in ("launch.py", "Start EIGETSU.cmd", "PORTABLE-README.md"):
        shutil.copyfile(ROOT / name, out / name)
    print(out)


if __name__ == "__main__":
    main()
