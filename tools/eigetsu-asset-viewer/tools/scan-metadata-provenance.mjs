// SPDX-License-Identifier: GPL-3.0-only
// CLI entry point. It always runs: never gate it on comparing paths, which
// differ through a junction or symlink alias and would exit 0 with no report.
// Importable code belongs in metadata-provenance-cli.mjs.
import {main} from "./metadata-provenance-cli.mjs";

main(process.argv.slice(2));
