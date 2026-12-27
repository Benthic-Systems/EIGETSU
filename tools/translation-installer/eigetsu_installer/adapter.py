"""Build a preview using only the session's verified synthetic archive."""
from collections import defaultdict
from .archive import Archive, parse_text, rewrite_text, write_archive, verify_archive, validate_format
from .font import patch_spanish, validate_spanish
from .packs import ID, fixture_hash, digest, validate_pack
from .transactions import sha256, TransactionManager


def transform(original, output, pack, progress):
    validate_pack(pack)
    h = fixture_hash()
    if sha256(original) != h:
        raise ValueError("Original is not the synthetic fixture.")
    with Archive(original) as arc:
        font, donor = arc.payload(0), arc.payload(1)
        patched = patch_spanish(font, donor)
        validate_spanish(font, patched)
        overrides = {0: patched}
        groups = defaultdict(dict)
        for entry in pack["entries"]:
            match = ID.fullmatch(entry["id"])
            index, row = int(match[2]), int(match[3])
            if index != 2:
                raise ValueError("Only the synthetic dialogue table is supported.")
            groups[index][row] = entry
        for index, rows in groups.items():
            payload = arc.payload(index)
            count, _, _, strings = parse_text(payload)
            edits = {}
            for row, entry in rows.items():
                if row >= count or digest(strings[row]) != entry["source_sha256"]:
                    raise ValueError("Source dialogue hash does not match.")
                validate_format(strings[row].decode("utf-8"), entry["text"])
                edits[row] = entry["text"]
            overrides[index] = rewrite_text(payload, edits)
    write_archive(original, output, overrides, progress)
    progress(80, "Verifying every resource")
    verify_archive(original, output, overrides)


def manager(root):
    from .session import check_session
    check_session(root)
    return TransactionManager(root, {"fixture-v1": fixture_hash()}, transform,
                              is_game_running=lambda: False, validate_pack=validate_pack)
