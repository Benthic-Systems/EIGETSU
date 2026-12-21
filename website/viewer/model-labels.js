// SPDX-License-Identifier: GPL-3.0-only
import {makePersonalLabel} from "./catalog.js";
// Curated character labels supplied by the project owner from the model
// contact sheet (2026-12-20). Names come from the owner; they are not independently verified. One character can own several models (DLC, child or
// alternate forms), so each row is a separate model. Rows for the same character
// share a name or alias. Joined to assets by SHA-256;
// the file ID lets the catalog panel locate a copy in an indexed game folder.
export const modelLabelRows = [
  {rank: 12, sha256: "f559e778d4e032216fe63bba7a68568f1f1dc4204ebeccafd5dbb40eefe57818", fileId: "b5ed3fea", name: "Saber", aliases: ["Yamato Takeru"]},
  {rank: 13, sha256: "7a53e013f149e63f951fe161f93b9fcc68e3fd6e3014166ac9b553dfbd41da07", fileId: "6abf2658", name: "Rogue Saber", aliases: ["Kiso Yoshinaka"]},
  {rank: 16, sha256: "ef867a2992e5493f1ce774de3bb50b25821aa6f574e401e6d8165747f332b352", fileId: "0004adb3", name: "Dorothea Coyett", aliases: []},
  {rank: 19, sha256: "c49ee4c3a7cacfe9d88644c2cf96e3576ee49f95d6dee4ec17a20d2f4aeeebc6", fileId: "b36a2832", name: "Chiemon", aliases: []},
  {rank: 21, sha256: "4bdf5b3f75cf18504b22d491298f201f077ab2b3ae5bb3a57be423cb2090d61e", fileId: "2d442b8d", name: "Saber DLC", aliases: ["Yamato Takeru"]},
  {rank: 26, sha256: "acf6dc644de45140d9a5aa6e233776557f17e41701b3e4eb27fdcb4bbf9f2f0a", fileId: "ab0b16ed", name: "Rogue Caster", aliases: ["Circe"]},
  {rank: 30, sha256: "de00097cd49b0ca104ba7e03d66d3b869299cae15848aa7026b119063a3573bf", fileId: "eb722a8b", name: "Archer", aliases: ["Zhou Yu"]},
  {rank: 33, sha256: "1857dc56555c76500661e255dcd5387b873b29d57e8d79d192e44d72ef51455a", fileId: "210016e8", name: "Kishimojin", aliases: []},
  {rank: 35, sha256: "7bc3c43c2b7a8ec04bbbada9ba390db202eade58259dac01ff0e47abcdf28e91", fileId: "11d1897d", name: "Lancer", aliases: ["Jeanne D'arc"]},
  {rank: 39, sha256: "3c68871c95fb853abd224cf35d19af96a062448dfed1401fc5c7deac7ac59d52", fileId: "fe888e1f", name: "Berserker", aliases: ["Musashi Miyamoto"]},
  {rank: 42, sha256: "09e1da600b2e5175b9937195f5ed33740f98b134604004ff1a6302893b64edc5", fileId: "c1b98ea8", name: "Rogue Rider", aliases: ["Tamamo Aria"]},
  {rank: 48, sha256: "acb1fc6b41e9db012ac2e5c8d8c8203eab7ce6c6f328ad23ab98500ed85ad5ab", fileId: "037cfd27", name: "Zheng Chenggong", aliases: []},
  {rank: 51, sha256: "a858ac076275d21812073db78fce7563be941a31c5be665a4fdeb15786c031e2", fileId: "d6e819d6", name: "Ototachibana-hime", aliases: []},
  {rank: 52, sha256: "63c11660e479a6181346e3fa70cf29e003797cd90095d1d6cedf45d088636b6d", fileId: "1af99436", name: "Ibuki-douji", aliases: []},
  {rank: 53, sha256: "9e01ef6aedc618eacbaf22af7c0d91fb858cc5c7cee6b7f305db94b2bcebeb88", fileId: "01c1f07a", name: "Assassin", aliases: ["Koga Saburo"]},
  {rank: 57, sha256: "f3e3159c4631c76e50a76dcf4c2bdf4acad0aec3702ff1ffa7a63a6de294a3ed", fileId: "e0a0a44c", name: "Rogue Berserker", aliases: ["Samson"]},
  {rank: 61, sha256: "4e13454e38ef2c10d892d1ed3d128ba9be77ddc3d91bc960ed9f0b73cbdf4743", fileId: "72263fc8", name: "Yui Shousetsu", aliases: []},
  {rank: 65, sha256: "570fee8a20ec5f14e8ee0d3c7954126cb38e051d75ddba9de2e7e81a6605a511", fileId: "d7740306", name: "Yagyuu Munenori", aliases: []},
  {rank: 70, sha256: "eb6f2f8dfb2754e46088fdc7bfdb13fb7bfb7c292d4dc43d73d6d3b238955892", fileId: "30d1683c", name: "Miyamoto Iori", aliases: []},
  {rank: 76, sha256: "89020f6ed85637e8d4bd0268e847bfe5ec20688f058e5d6ee01275d493b40a01", fileId: "87ac2d59", name: "Miyamoto Iori DLC", aliases: []},
  {rank: 83, sha256: "2c96f1174098bb35198df1f816f94b920de2a93e7bf11892f23d186835319767", fileId: "49efb354", name: "Zhao Yun", aliases: []},
  {rank: 88, sha256: "420930e68337eb01a06422c5f2a9adea38ae210822886ae44a47cdd5f7b65f2b", fileId: "b256fdb9", name: "Boss", aliases: ["Gilgamesh"]},
  {rank: 99, sha256: "da9cd9fc3582855562bf7148b843a965f6fdda846b9a67cf3fab67903e762d67", fileId: "40819f61", name: "Rider", aliases: ["Ushi Gozen"]},
  {rank: 107, sha256: "9e60a49cb2f5eda0a1a3ca733277226d3da0a0dadd32c1f59f808d461165b437", fileId: "86814181", name: "Tsuchimikado Yasuhiro", aliases: []},
  {rank: 108, sha256: "2d0e6bd6ff550c831a2b5dab8204a60a849a3872e85e0b712f33a1611e97ab08", fileId: "a2d67d97", name: "Rogue Assassin", aliases: ["Li Shuwen"]},
  {rank: 114, sha256: "4d5a741738893ace55f3c0c67c633bc5c5430858d38b7011858314d3d2e867b7", fileId: "8506c61c", name: "Kaya Ogasawara", aliases: []},
  {rank: 120, sha256: "feac5241edfd3cc44db439386c4177792ee800a3144ec0d9fda43267ab98ce13", fileId: "7ccaf2ec", name: "Yui Shousetsu", aliases: ["Child"]},
  {rank: 125, sha256: "4f77b228e4f954047eecb27bc91bfdbd9b9514d299f9b8b2267accb2fedb9cc1", fileId: "aff23f87", name: "Gilgamesh", aliases: []},
  {rank: 128, sha256: "8abc4fc5d03ba2242cb948cf8212d9f784bc0c664cfff5199fadb7ede3e5880d", fileId: "14178666", name: "Caster", aliases: ["Hieda-no-Are"]},
  {rank: 133, sha256: "f0c6ddfa3e84b57b6f45e89ac4d644d417e7b4e0bc5c7cb2e13a43ebd5869b57", fileId: "80e36af3", name: "Rogue Lancer", aliases: ["Cu Chulainn"]},
  {rank: 142, sha256: "7fdde2bf04e9c331da602f7ef3c164ca69d0951ec0271e54d6952f5ea65bc822", fileId: "b88aa7cd", name: "Rogue Archer", aliases: ["Arjuna"]},
  {rank: 169, sha256: "8373d4e8a0cca5e6e3619658fdea072ca78bba6154fb685326b1a46391fd68c9", fileId: "72480a7b", name: "Rider", aliases: ["Ushi Gozen"]}
];

// Built-in personal labels: the owner's names are authoritative for these
// models but are not independently verified, so they use the personal kind.
export const curatedLabels = modelLabelRows.map(row => {
  try {
    return {...makePersonalLabel({
      name: row.name,
      aliases: (row.aliases || []).join(","),
      variant: "Contact sheet",
      evidence: "Character label supplied by the project owner from the model contact sheet (2026-12-20); the identity is not independently verified.",
      sha256: row.sha256,
      fileId: row.fileId
    }), builtin: true};
  } catch { return null; }
}).filter(Boolean);

// A local label takes precedence for the same SHA-256. Removing it reveals
// the built-in label again. Each hash has one personal label and one ID.
export function mergePersonalLabels(personal = []) {
  const labels = new Map(curatedLabels.map(label => [label.sha256, label]));
  for (const label of personal) labels.set(label.sha256, label);
  return [...labels.values()];
}
