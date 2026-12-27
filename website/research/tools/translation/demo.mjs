// SPDX-License-Identifier: GPL-3.0-only
// Fictional examples written for the interface. No game text or assets.
const examples = [
  ["01 · The observatory", "001", "obs-01", "星図を見せてください。", "May I see the star chart?", "¿Puedo ver el mapa estelar?", "approved"],
  ["01 · The observatory", "002", "obs-02", "灯りを消さないで。", "Don't turn off the lamp.", "No apagues la lámpara.", "in-review"],
  ["01 · The observatory", "003", "obs-03", "窓の外に月が見える。", "The moon is visible outside the window.", "La luna se ve por la ventana.", "draft"],
  ["01 · The observatory", "004", "obs-04", "次の記録を開きます。", "Opening the next record.", "", "unstarted"],
  ["01 · The observatory", "005", "obs-05", "{name}、準備はいいですか？", "{name}, are you ready?", "¿Estás listo, {name}?", "changes-requested"],
  ["02 · The crossing", "001", "cross-01", "橋はまだ遠い。", "The bridge is still far away.", "El puente aún queda lejos.", "approved"],
  ["02 · The crossing", "002", "cross-02", "川の音を聞いて。", "Listen to the river.", "", "unstarted"],
  ["02 · The crossing", "003", "cross-03", "向こうで待ちます。", "I'll wait on the other side.", "", "unstarted"],
  ["03 · The archive", "001", "arc-01", "本を棚に戻して。", "Return the book to the shelf.", "", "unstarted"],
  ["03 · The archive", "002", "arc-02", "ここには地図がある。", "There are maps here.", "", "unstarted"]
];
export function createDemo() {
  return {
    name: "Moonlit Atlas", language: "es", demo: true, capability: null,
    glossary: [
      { source: "star chart", target: "mapa estelar", note: "Use consistently in the observatory." },
      { source: "record", target: "registro", note: "A written archive entry." }
    ],
    rows: examples.map(([chapter, id, dialogue_id, ja, en, es, status]) => ({
      chapter, id, dialogue_id, ja, en, es, status,
      note: id === "001" && dialogue_id === "obs-01" ? "The speaker is asking politely." : "",
      reviewNote: status === "changes-requested" ? "Check the speaker's register." : ""
    }))
  };
}
