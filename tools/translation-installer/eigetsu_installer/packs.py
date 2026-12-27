"""Local preview packs and Workbench handoff validation. No release trust is configured."""
import hashlib
from functools import lru_cache
import json
import re

from .archive import validate_format
from .font import WANTED
from .fixture import fixture_bytes, SOURCE

BUILD = "fixture-v1"
MAX_BYTES = 8 * 1024 * 1024
ID = re.compile(r"arch:([0-9a-f]{16}):(0|[1-9][0-9]*):(0|[1-9][0-9]*)\Z")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def source_hash(text):
    return digest(text.encode("utf-8"))


@lru_cache(maxsize=1)
def fixture_hash():
    return digest(fixture_bytes())


def parse_json(raw):
    if len(raw) > MAX_BYTES:
        raise ValueError("File exceeds the 8 MiB preview limit.")

    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("Duplicate JSON field.")
            result[key] = value
        return result

    def invalid(_):
        raise ValueError("Only integer JSON numbers are supported.")

    try:
        return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=pairs,
                          parse_float=invalid, parse_constant=invalid)
    except (UnicodeError, RecursionError, json.JSONDecodeError) as exc:
        raise ValueError("Invalid UTF-8 JSON.") from exc


def fields(obj, expected):
    if not isinstance(obj, dict) or set(obj) != set(expected):
        raise ValueError("Unexpected or missing fields.")


def validate_pack(pack):
    fields(pack, ("format", "schema", "channel", "id", "version", "language",
                  "build", "archive_sha256", "entries"))
    if (pack["format"] != "eigetsu.preview-pack" or type(pack["schema"]) is not int
        or pack["schema"] != 1 or pack["channel"] != "synthetic-preview"
        or pack["build"] != BUILD or pack["archive_sha256"] != fixture_hash()
        or pack["language"] != "es"):
        raise ValueError("Only Spanish synthetic preview packs for fixture-v1 are supported.")
    if not isinstance(pack["id"], str) or not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,63}", pack["id"]):
        raise ValueError("Invalid pack ID.")
    if not isinstance(pack["version"], str) or not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", pack["version"]):
        raise ValueError("Invalid pack version.")
    entries = pack["entries"]
    if not isinstance(entries, list) or not 0 < len(entries) <= 10000:
        raise ValueError("Invalid entry count.")
    seen = set()
    for entry in entries:
        fields(entry, ("id", "source_sha256", "text"))
        match = ID.fullmatch(entry["id"]) if isinstance(entry["id"], str) else None
        if not match or match[1] != pack["archive_sha256"][:16] or entry["id"] in seen:
            raise ValueError("Invalid or duplicate archive ID.")
        seen.add(entry["id"])
        if not isinstance(entry["source_sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", entry["source_sha256"]):
            raise ValueError("Invalid source hash.")
        index, row = int(match[2]), int(match[3])
        if index != 2 or row >= len(SOURCE) or entry["source_sha256"] != source_hash(SOURCE[row]):
            raise ValueError("Archive coordinate or source hash does not match the fixture.")
        text = entry["text"]
        if (not isinstance(text, str) or not text.strip() or len(text) > 65536
            or any(not (32 <= ord(c) <= 126 or c in "\n\t" or ord(c) in WANTED) for c in text)):
            raise ValueError("Translation contains unsupported characters or is empty.")
        validate_format(SOURCE[row], text)
    return pack


def demo_pack():
    h = fixture_hash()
    return validate_pack(dict(format="eigetsu.preview-pack", schema=1, channel="synthetic-preview",
        id="es-demo", version="0.1.0", language="es", build=BUILD, archive_sha256=h,
        entries=[dict(id=f"arch:{h[:16]}:2:{i}", source_sha256=source_hash(source), text=target)
                 for i, (source, target) in enumerate(zip(
                     ["The trail is quiet.", "We should rest."],
                     ["El sendero está tranquilo.", "Deberíamos descansar."]))]))


STATUSES = {"unstarted", "draft", "in-review", "changes-requested", "approved"}
COLUMNS = ["id", "dialogue_id", "ja", "en", "es"]


def workbench_csv(text):
    """Match the Workbench CSV reader, including quoted newlines and quotes."""
    if not isinstance(text, str):
        raise ValueError("Invalid Workbench CSV.")
    text = text.removeprefix("\ufeff")
    rows, row, field = [], [], ""
    quoted = closed = False
    i = 0
    while i < len(text):
        c = text[i]
        if quoted:
            if c == '"' and i + 1 < len(text) and text[i + 1] == '"':
                field += '"'
                i += 1
            elif c == '"':
                quoted, closed = False, True
            else:
                field += c
        elif c == ",":
            row.append(field)
            field, closed = "", False
        elif c in "\r\n":
            row.append(field)
            rows.append(row)
            row, field, closed = [], "", False
            if c == "\r" and i + 1 < len(text) and text[i + 1] == "\n":
                i += 1
        elif closed:
            raise ValueError("Unexpected text after quoted CSV field.")
        elif c == '"':
            if field:
                raise ValueError("Unexpected quote in CSV field.")
            quoted = True
        else:
            field += c
        i += 1
    if quoted:
        raise ValueError("Unclosed CSV field.")
    if row or field or closed:
        rows.append(row + [field])
    if not rows or len(rows[0]) != len(COLUMNS) or set(rows[0]) != set(COLUMNS):
        raise ValueError("Unexpected Workbench CSV columns.")
    result, ids = [], set()
    for values in rows[1:]:
        if len(values) != len(COLUMNS):
            raise ValueError("Invalid Workbench CSV row.")
        line = dict(zip(rows[0], values))
        if not line["id"] or not line["dialogue_id"] or line["id"] in ids:
            raise ValueError("Missing or duplicate Workbench ID.")
        ids.add(line["id"])
        result.append(line)
    return result


def reviewed_lines(handoff):
    """Validate the same chapter, review and glossary rules as restoreHandoff."""
    if (not isinstance(handoff, dict) or type(handoff.get("schemaVersion")) is not int
        or handoff["schemaVersion"] != 1 or handoff.get("format") != "eigetsu-translation-handoff"
        or handoff.get("language") != "es" or type(handoff.get("demo")) is not bool
        or not isinstance(handoff.get("project"), str) or not handoff["project"].strip()
        or not isinstance(handoff.get("chapters"), list) or not handoff["chapters"]
        or not isinstance(handoff.get("glossary"), list)):
        raise ValueError("Invalid version 1 Spanish Workbench handoff.")
    names, lines = set(), []
    for chapter in handoff["chapters"]:
        if (not isinstance(chapter, dict) or not isinstance(chapter.get("chapter"), str)
            or not chapter["chapter"].strip() or chapter["chapter"] in names
            or not isinstance(chapter.get("review"), list)):
            raise ValueError("Invalid or duplicate chapter.")
        name = chapter["chapter"]
        names.add(name)
        records = workbench_csv(chapter.get("csv"))
        reviews = {}
        for review in chapter["review"]:
            if (not isinstance(review, dict)
                or not all(isinstance(review.get(k), str) for k in ("id", "dialogue_id", "note", "reviewNote"))
                or not isinstance(review.get("status"), str) or review["status"] not in STATUSES
                or review["id"] in reviews):
                raise ValueError("Invalid or duplicate review metadata.")
            reviews[review["id"]] = review
        if len(reviews) != len(records):
            raise ValueError("Review metadata does not match the chapter.")
        for line in records:
            review = reviews.get(line["id"])
            if (not review or review["dialogue_id"] != line["dialogue_id"]
                or (review["status"] != "unstarted" and not line["es"].strip())
                or (review["status"] == "unstarted" and line["es"].strip())):
                raise ValueError("Review metadata does not match the line.")
            lines.append((name, line, review))
    for term in handoff["glossary"]:
        if not isinstance(term, dict) or not all(isinstance(term.get(k), str) for k in ("source", "target", "note")):
            raise ValueError("Invalid glossary.")
    capability = handoff.get("capability")
    if capability is not None:
        if (not isinstance(capability, dict) or type(capability.get("schemaVersion")) is not int
            or capability["schemaVersion"] != 1 or capability.get("language") != "es"
            or not isinstance(capability.get("scope"), str) or not capability["scope"].strip()
            or not isinstance(capability.get("verifiedAt"), str)
            or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", capability["verifiedAt"])
            or not isinstance(capability.get("codepoints"), list) or not capability["codepoints"]
            or not all(type(n) is int and 0 <= n <= 0x10ffff and not 0xd800 <= n <= 0xdfff
                       for n in capability["codepoints"])):
            raise ValueError("Invalid capability manifest.")
    return lines


def compile_handoff(handoff, mapping, source_rows):
    """Require complete explicit mapping and approved Workbench review records."""
    lines = reviewed_lines(handoff)
    fields(mapping, ("format", "schema", "build", "archive_sha256", "rows"))
    h = fixture_hash()
    if (mapping["format"] != "eigetsu.preview-map" or type(mapping["schema"]) is not int
        or mapping["schema"] != 1 or mapping["build"] != BUILD or mapping["archive_sha256"] != h
        or not isinstance(mapping["rows"], list)):
        raise ValueError("Mapping does not match the synthetic fixture.")
    mapped, targets = {}, set()
    for row in mapping["rows"]:
        fields(row, ("chapter", "id", "dialogue_id", "entry_index", "row", "source_sha256"))
        key = tuple(row[k] for k in ("chapter", "id", "dialogue_id"))
        coord = (row["entry_index"], row["row"])
        if (not all(isinstance(k, str) and k for k in key)
            or not all(type(n) is int and n >= 0 for n in coord)
            or key in mapped or coord in targets):
            raise ValueError("Duplicate or invalid mapping.")
        mapped[key] = row
        targets.add(coord)
    entries, seen = [], set()
    for name, line, review in lines:
        key = (name, line["id"], line["dialogue_id"])
        if key not in mapped or review["status"] != "approved":
            raise ValueError("Every line needs a unique mapping and approved review.")
        seen.add(key)
        row = mapped[key]
        coord = (row["entry_index"], row["row"])
        source = source_rows.get(coord)
        if source is None or line["en"] != source or row["source_sha256"] != source_hash(source):
            raise ValueError("Mapped source differs from the fixture.")
        validate_format(source, line["es"])
        entries.append(dict(id=f"arch:{h[:16]}:{coord[0]}:{coord[1]}",
                            source_sha256=source_hash(source), text=line["es"]))
    if seen != set(mapped):
        raise ValueError("Mapping has unmatched lines.")
    return validate_pack(dict(format="eigetsu.preview-pack", schema=1, channel="synthetic-preview",
        id="es-workbench", version="0.1.0", language="es", build=BUILD, archive_sha256=h, entries=entries))
