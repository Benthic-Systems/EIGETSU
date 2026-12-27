"""Build local synthetic packs from Workbench review handoffs."""
import argparse
import csv
import io
import json
from pathlib import Path
from .fixture import SOURCE
from .packs import BUILD, MAX_BYTES, compile_handoff, demo_pack, fixture_hash, parse_json, source_hash


def read_json(path):
    with open(path, "rb") as f:
        return parse_json(f.read(MAX_BYTES + 1))


def write_json(path, value):
    with open(path, "x", encoding="utf-8", newline="\n") as f:
        json.dump(value, f, ensure_ascii=False, indent=2, allow_nan=False)
        f.write("\n")


def demo_handoff():
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(["id", "dialogue_id", "ja", "en", "es"])
    reviews, mapping = [], []
    for i, (source, entry) in enumerate(zip(SOURCE, demo_pack()["entries"])):
        ident, dialogue = f"line-{i}", f"dialogue-{i}"
        writer.writerow([ident, dialogue, "", source, entry["text"]])
        reviews.append(dict(id=ident, dialogue_id=dialogue, status="approved", note="", reviewNote=""))
        mapping.append(dict(chapter="Fictional trail", id=ident, dialogue_id=dialogue,
                            entry_index=2, row=i, source_sha256=source_hash(source)))
    handoff = dict(schemaVersion=1, format="eigetsu-translation-handoff", language="es",
        project="Fictional trail", demo=True, generatedAt="2026-12-27T00:00:00Z",
        chapters=[dict(chapter="Fictional trail", csv=stream.getvalue(), review=reviews)],
        glossary=[], capability=None)
    return handoff, dict(format="eigetsu.preview-map", schema=1, build=BUILD,
                         archive_sha256=fixture_hash(), rows=mapping)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    demo = sub.add_parser("export-demo", help="Write fictional handoff and mapping to a new directory")
    demo.add_argument("directory", type=Path)
    build = sub.add_parser("compile", help="Compile an approved fictional Workbench handoff")
    build.add_argument("--handoff", required=True, type=Path)
    build.add_argument("--map", required=True, type=Path)
    build.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    try:
        if args.command == "export-demo":
            args.directory.mkdir(parents=False, exist_ok=False)
            handoff, mapping = demo_handoff()
            write_json(args.directory / "handoff.json", handoff)
            write_json(args.directory / "map.json", mapping)
        else:
            sources = {(2, i): text for i, text in enumerate(SOURCE)}
            pack = compile_handoff(read_json(args.handoff), read_json(args.map), sources)
            write_json(args.out, pack)
    except (OSError, ValueError, KeyError, TypeError, csv.Error) as exc:
        parser.exit(1, f"Preview compilation refused: {exc}\n")


if __name__ == "__main__":
    main()
