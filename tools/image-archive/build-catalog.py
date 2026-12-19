"""Build a public metadata catalog from a local download report. Never copies images."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

CHARACTERS = ("saber", "archer", "lancer", "rider", "caster", "assassin", "berserker")
CATEGORIES = (
    ("tokudaipanel", "Special panel"),
    ("acrylicstand", "Acrylic stand"),
    ("canbadge", "Can badge"),
    ("shikishi", "Shikishi"),
    ("b3poster", "Poster"),
    ("_art_", "Illustration"),
)


# Descriptive labels for images whose source filenames are opaque IDs.
# These describe the visible lottery graphics without identifying characters.
DISPLAY_NAMES = {
    'Fate_4ee7e0bd-88b2-49ac-99a5-6574342c5b0f.webp': '3rd anniversary lottery · Merchandise overview',
    'Fate_de04eff2-5b82-4630-b9f9-92ab3702e35e.webp': '3rd anniversary lottery · Prize lineup',
    '1_f1e8e379-47fd-4e83-b6c6-460d7a9bdfce.webp': '3rd anniversary lottery · Set bonuses',
}


def public_url(value):
    u = urlsplit(value)
    if u.scheme != "https" or not u.hostname or u.username or u.password:
        raise ValueError("Expected an HTTPS URL without credentials")
    return value


def build(folder, page, title):
    public_url(page)
    report = folder / "_download_report.txt"
    items = []
    seen = set()
    for line in report.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip():
            continue
        fields = line.split("\t")
        if len(fields) != 4 or fields[0] != "OK":
            raise ValueError("Unexpected report row")
        _, expected_size, name, url = fields
        if Path(name).name != name or "/" in name or "\\" in name or name in seen:
            raise ValueError("Unsafe or duplicate filename")
        seen.add(name)
        public_url(url)
        path = folder / name
        data = path.read_bytes()
        if len(data) != int(expected_size):
            raise ValueError("Size mismatch: " + name)
        if not (data.startswith(b"\x89PNG\r\n\x1a\n") or
                (data[:4] == b"RIFF" and data[8:12] == b"WEBP") or
                data.startswith(b"\xff\xd8\xff") or data[:6] in (b"GIF87a", b"GIF89a")):
            raise ValueError("Unsupported image signature: " + name)
        lower = name.lower()
        category = next((label for token, label in CATEGORIES if token in lower), "Other")
        character = next((c.title() for c in CHARACTERS if re.search(r"[_-]" + c + r"(?:\.|[_-])", lower)), None)
        label = Path(name).stem if category == "Other" else category + (" · " + character if character else "")
        if category == "Other":
            label = DISPLAY_NAMES.get(name, label)
        items.append({"name": label, "filename": name, "category": category,
                      "character": character, "size": len(data),
                      "sha256": hashlib.sha256(data).hexdigest(), "imageUrl": url})
    return {"version": 1, "title": title, "sourcePage": page, "items": items}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--folder", type=Path, required=True)
    parser.add_argument("--page", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = build(args.folder, args.page, args.title)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Cataloged", len(result["items"]), "images;", sum(x["size"] for x in result["items"]), "bytes")
