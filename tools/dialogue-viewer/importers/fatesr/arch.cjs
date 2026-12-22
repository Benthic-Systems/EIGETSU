// SPDX-License-Identifier: GPL-3.0-only
// Node entry point for the shared ARCH parser. The implementation lives in
// ../../arch-core.js, which the browser viewer and worker load as well, so the
// CLI and the page always run the same parsing code. No game data is included.

"use strict";

const core = require("../../arch-core.js");

module.exports = {
  ARCH_MAGIC: core.ARCH_MAGIC,
  HEADER_SIZE: core.HEADER_SIZE,
  GROUP_SIZE: core.GROUP_SIZE,
  LANGUAGES: core.LANGUAGES,
  parseArch: core.parseArch,
  parseResource: core.parseResource,
  parseTable: core.parseTable,
  tableEntries: core.tableEntries,
  languageGroups: core.languageGroups,
  languageEvidence: core.languageEvidence,
  classify: core.classify,
  ktHash: core.ktHash,
  isIdentifier: core.isIdentifier,
  isIdList: core.isIdList,
  isPlaceholder: core.isPlaceholder
};
