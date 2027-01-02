// SPDX-License-Identifier: GPL-3.0-only
// Character Atlas data: who is on the graph and which relationships are
// supported, each with compact provenance. Notes are original paraphrases,
// never game text. The graph shows selected relationships, not every meeting.
//
// Edge fields: a / b (character ids), type (RELATION_TYPES), label, sources
// (SOURCES ids), note (what the source supports) and, when it applies,
// route (a ROUTES id, or a list of them) or dlc (1-3). Without either, a
// relationship holds on every route. directed means a does it to b. where says in plain words which scene to
// replay, and is required with the "game-text" source.
//
// close (1-3) overrides the distance from the centre that CLOSENESS gives the
// type. It is an editorial layout choice, not a ranking taken from the game:
// 1 household, lifelong or contract ties; 2 ties that shape the main story;
// 3 temporary allies and acquaintances. Use it only where the type misleads.

export const DEFAULT_FOCUS = "iori";

export const SOURCES = {
  "official-characters": {
    title: "Official site, Characters",
    url: "https://www.koeitecmoamerica.com/fate-sr/characters/",
    level: "official",
  },
  "official-dlc": {
    title: "Official site, DLC",
    url: "https://www.koeitecmoamerica.com/fate-sr/dlc/",
    level: "official",
  },
  "game-text": {
    title: "Fate/Samurai Remnant, in-game text",
    url: "https://www.koeitecmoamerica.com/fate-sr/",
    level: "primary",
  },
  "logbook": {
    title: "In-game Logbook biographies (secondary transcription)",
    url: "https://typemoon.fandom.com/wiki/Encyclopedia/FSR#Logbook",
    level: "logbook transcription",
  },
  "material": {
    title: "Fate/Samurai Remnant material profiles (fan translation)",
    url: "https://typemoon.fandom.com/wiki/Encyclopedia/FSR#Material",
    level: "guidebook translation",
  },
  "logbook-index": {
    title: "In-game Logbook, supporting cast (second transcription)",
    url: "https://koeitecmo.wiki/wiki/Fate/Samurai_Remnant/Logbook",
    // The page refused automated reading, so these claims were checked only
    // against search-index summaries of it. Confirm in game before promoting.
    level: "indexed summary",
  },
  "articles": {
    title: "TYPE-MOON Wiki character articles",
    url: "https://typemoon.fandom.com/wiki/Fate/Samurai_Remnant",
    level: "secondary article",
  },
};

export const ROUTES = {
  "light": "A Ray of Light",
  "flames": "Flames of Resentment",
  "darkness": "Entreat the Darkness",
};

export const RELATION_TYPES = {
  contract: "Contract",
  family: "Family",
  teaching: "Teaching",
  alliance: "Alliance or service",
  bond: "Friendship or regard",
  conflict: "Conflict",
  origin: "Identity or origin",
};

export const CLOSENESS = { contract: 1, family: 1, teaching: 2, origin: 2, bond: 2, conflict: 2, alliance: 3 };

// The cast bank groups, in display order, and the kinds each one holds.
export const GROUPS = {
  pair: { name: "Masters and paired Servants", kinds: ["master", "servant"] },
  rogue: { name: "Rogues", kinds: ["rogue"] },
  story: { name: "Supporting cast", kinds: ["story"] },
  dlc: { name: "DLC", kinds: ["dlc"] },
  past: { name: "Iori's past", kinds: ["past"] },
};
// The small mark on a portrait.
export const MARKS = { master: "Master", servant: "Servant", rogue: "Rogue Servant" };

// kind: master | servant | rogue | story | past | dlc
// also is a MARKS id for someone whose kind does not say it, such as a rogue
// Servant added by DLC. Nobody is listed twice.
// short is the label on the graph when the full name is longer than needed.
// initials are the fallback portrait. tag separates two people of one name.
// aliases also match local file names.
export const CHARACTERS = [
  { id: "iori", name: "Miyamoto Iori", short: "Iori", role: "Saber's Master", kind: "master", initials: "MI", aliases: [] },
  { id: "zheng", name: "Zheng Chenggong", short: "Zheng", role: "Archer's Master", kind: "master", initials: "ZC", aliases: ["Koxinga", "Tei Seikou"] },
  { id: "chiemon", name: "Chiemon", role: "Lancer's Master", kind: "master", initials: "Ch", aliases: [] },
  { id: "yui", name: "Yui Shousetsu", short: "Shousetsu", role: "Rider's Master", kind: "master", initials: "YS", aliases: ["Yui Shosetsu"] },
  { id: "yasuhiro", name: "Tsuchimikado Yasuhiro", short: "Yasuhiro", role: "Caster's Master", kind: "master", initials: "TY", aliases: [] },
  { id: "dorothea", name: "Dorothea Coyett", short: "Dorothea", role: "Assassin's Master", kind: "master", initials: "DC", aliases: [] },
  { id: "takao", name: "Takao Dayu", short: "Takao", role: "Berserker's Master", kind: "master", initials: "TD", aliases: [] },

  { id: "takeru", name: "Yamato Takeru", short: "Saber", role: "Saber", kind: "servant", initials: "YT", aliases: ["Saber"] },
  { id: "zhou-yu", name: "Zhou Yu", role: "Archer", kind: "servant", initials: "ZY", aliases: ["Archer"] },
  { id: "jeanne", name: "Jeanne d'Arc", short: "Jeanne", role: "Lancer", kind: "servant", initials: "JA", aliases: ["Lancer"] },
  { id: "ushi-gozen", name: "Ushi Gozen", role: "Rider, also Raikou", kind: "servant", initials: "UG", aliases: ["Minamoto-no-Raikou", "Raikou", "Rider"] },
  { id: "are", name: "Hieda-no-Are", role: "Caster", kind: "servant", initials: "HA", aliases: ["Caster"] },
  { id: "saburou", name: "Kouga Saburou", short: "Saburou", role: "Assassin", kind: "servant", initials: "KS", aliases: ["Koga Saburo", "Assassin"] },
  { id: "musashi-berserker", name: "Miyamoto Musashi", short: "Musashi (female)", tag: "female", role: "Berserker", kind: "servant", initials: "MM", aliases: ["Berserker", "Musashi female"] },

  { id: "yoshinaka", name: "Kiso Yoshinaka", short: "Yoshinaka", role: "Rogue Saber", kind: "rogue", initials: "KY", aliases: ["Minamoto-no-Yoshinaka"] },
  { id: "arjuna", name: "Arjuna", role: "Rogue Archer", kind: "rogue", initials: "Ar", aliases: ["Rogue Archer"] },
  { id: "cu-chulainn", name: "Cú Chulainn", role: "Rogue Lancer", kind: "rogue", initials: "CC", aliases: ["Rogue Lancer"] },
  { id: "aria", name: "Tamamo Aria", short: "Aria", role: "Rogue Rider", kind: "rogue", initials: "TA", aliases: [] },
  { id: "circe", name: "Circe", role: "Rogue Caster", kind: "rogue", initials: "Ci", aliases: ["Rogue Caster"] },
  { id: "li-shuwen", name: "Li Shuwen", role: "Rogue Assassin", kind: "rogue", initials: "LS", aliases: ["Rogue Assassin"] },
  { id: "samson", name: "Samson", role: "Rogue Berserker", kind: "rogue", initials: "Sa", aliases: [] },
  { id: "gilgamesh", name: "Gilgamesh", role: "Boss, Rogue Ruler", kind: "rogue", initials: "Gi", aliases: ["Boss"] },

  { id: "kaya", name: "Ogasawara Kaya", short: "Kaya", role: "Iori's sister", kind: "story", initials: "OK", aliases: [] },
  { id: "ototachibana", name: "Ototachibana-hime", short: "Ototachibana", role: "Fifteenth Servant, within Kaya", kind: "story", also: "servant", initials: "OT", aliases: ["Tachibana-hime", "Ototachibana"] },
  { id: "musashi-teacher", name: "Miyamoto Musashi", short: "Teacher Musashi", tag: "male", role: "Iori's late master", kind: "past", initials: "MM", aliases: ["Musashi male"] },
  { id: "crimson-codex", name: "Crimson Codex", role: "Living grimoire", kind: "story", initials: "Cx", aliases: [] },
  { id: "kojirou", name: "Sasaki Kojirou", short: "Kojirou", role: "Swordsman", kind: "past", initials: "SK", aliases: ["Sasaki Kojiro"] },
  // The game never names this person, so no identity is suggested.
  { id: "sword-saint", name: "Unnamed Sword Saint", short: "Sword Saint", role: "Swordsman seen in Iori's childhood", kind: "past", initials: "SS", aliases: ["Sword Saint"] },
  { id: "yagorou", name: "Yagorou Gang", role: "Bandits led by Yagorou", kind: "past", initials: "YG", aliases: ["Yagorou"] },
  { id: "sukenoshin", name: "Arai Sukenoshin", short: "Sukenoshin", role: "Constable", kind: "story", initials: "AS", aliases: [] },
  { id: "yamabuki", name: "Yamabuki", role: "Courtesan", kind: "story", initials: "Ya", aliases: [] },
  { id: "cai-yulian", name: "Cai Yulian", role: "Zheng's retainer", kind: "story", initials: "CY", aliases: [] },
  { id: "giovanni", name: "Giovanni", role: "Coyett attendant", kind: "story", initials: "Gv", aliases: [] },
  { id: "takatoshi", name: "Tsuchimikado Takatoshi", short: "Takatoshi", role: "Onmyouji", kind: "story", initials: "TT", aliases: [] },
  { id: "souiken", name: "Mori Souiken", short: "Souiken", role: "Late sorcerer", kind: "story", initials: "MS", aliases: [] },

  { id: "ibuki", name: "Ibuki-Douji", short: "Ibuki", role: "Ruler, DLC\u00a01", kind: "dlc", also: "servant", initials: "ID", aliases: [] },
  { id: "munenori", name: "Yagyu Munenori", short: "Munenori", role: "Rogue Saber, DLC\u00a02", kind: "dlc", also: "rogue", initials: "YM", aliases: ["Yagyuu Munenori", "Yagyu Tajima-no-Kami Munenori"] },
  { id: "zhao-yun", name: "Zhao Yun", role: "Rogue Rider, DLC\u00a03", kind: "dlc", also: "rogue", initials: "Zh", aliases: ["Zhao Zilong"] },
  { id: "kishimojin", name: "Kishimojin", role: "Rogue Berserker, DLC\u00a03", kind: "dlc", also: "rogue", initials: "Ki", aliases: [] },
];

export const RELATIONSHIPS = [
  // The seven original Master and Servant pairs.
  { id: "contract-saber", a: "iori", b: "takeru", type: "contract", label: "Master and Servant", sources: ["official-characters", "logbook"], note: "Saber is summoned to Iori and forms a contract with him." },
  { id: "contract-archer", a: "zheng", b: "zhou-yu", type: "contract", label: "Master and Servant", sources: ["logbook"], note: "Zheng is Archer's Master and a trusted friend." },
  { id: "contract-lancer", a: "chiemon", b: "jeanne", type: "contract", label: "Master and Servant", sources: ["logbook"], note: "Chiemon summoned Lancer; his hatred distorted her." },
  { id: "contract-rider", a: "yui", b: "ushi-gozen", type: "contract", label: "Master and Servant", sources: ["logbook"], note: "One Servant under two identities: Raikou, later revealed as Ushi Gozen." },
  { id: "contract-caster", a: "yasuhiro", b: "are", type: "contract", label: "Master and Servant", sources: ["logbook"], note: "Yasuhiro holds the Command Spells; Caster treats him as a collaborator." },
  { id: "contract-assassin", a: "dorothea", b: "saburou", type: "contract", label: "Master and Servant", sources: ["logbook"], note: "Dorothea summoned Assassin." },
  { id: "contract-berserker", a: "takao", b: "musashi-berserker", type: "contract", label: "Makeshift contract", makeshift: true, sources: ["logbook"], note: "They act as Master and Servant, but the Logbook says no formal contract was formed." },

  // Around Iori.
  { id: "iori-kaya", a: "iori", b: "kaya", type: "family", label: "Adoptive siblings", sources: ["logbook", "articles"], note: "Both were adopted by Musashi; Kaya later joined the Ogasawara family." },
  { id: "iori-musashi-teacher", a: "iori", b: "musashi-teacher", type: "family", label: "Adoptive father, teacher", sources: ["official-characters", "logbook"], note: "The male Musashi of this world raised and trained Iori, and died before the game." },
  { id: "iori-musashi-berserker", a: "iori", b: "musashi-berserker", type: "conflict", label: "Farewell duel", sources: ["logbook"], note: "She is another world's Musashi, not the man who raised him. She asks Iori for a duel." },
  { id: "iori-kojirou", a: "iori", b: "kojirou", type: "teaching", label: "Second teacher", sources: ["articles", "logbook"], note: "Iori studied under his late master's rival; the Logbook confirms the technique's origin." },
  { id: "iori-codex", a: "iori", b: "crimson-codex", type: "teaching", label: "Teaches magecraft", close: 1, sources: ["material"], note: "Iori learned jewel magecraft from the grimoire." },
  { id: "iori-sukenoshin", a: "iori", b: "sukenoshin", type: "bond", label: "Friend, gives him work", sources: ["articles", "official-dlc"], note: "The constable brings Iori jobs around Edo." },
  { id: "iori-zheng", a: "iori", b: "zheng", type: "alliance", label: "Temporary alliance", close: 2, sources: ["logbook"], note: "Zheng proposes a pact with Iori and Saber." },
  { id: "iori-dorothea", a: "iori", b: "dorothea", type: "alliance", label: "Enemy, then ally", close: 2, sources: ["logbook"], note: "She attacks him first, then allies temporarily after losing control of Assassin." },
  { id: "iori-chiemon", a: "iori", b: "chiemon", type: "conflict", label: "Enemies", sources: ["logbook"], note: "Chiemon sees a demon like himself behind Iori's manner and despises him." },
  { id: "iori-yui", a: "iori", b: "yui", type: "bond", label: "Rival who admires him", sources: ["logbook", "material"], note: "She attacks him, is later saved by him and sees hope in his conduct." },
  { id: "iori-yoshinaka", a: "iori", b: "yoshinaka", type: "alliance", label: "Pledges his aid", sources: ["logbook"], note: "Rogue Saber fights beside Iori and Saber." },
  { id: "iori-arjuna", a: "iori", b: "arjuna", type: "alliance", label: "Foe turned ally", sources: ["logbook"], note: "Attacks on sight, then agrees to an alliance." },
  { id: "iori-cu", a: "iori", b: "cu-chulainn", type: "alliance", label: "Foe turned ally", sources: ["logbook"], note: "After a misunderstanding and a serious bout he promises his help." },
  { id: "iori-aria", a: "iori", b: "aria", type: "bond", label: "Takes a liking to him", close: 3, sources: ["logbook", "material"], note: "She asks for his eye in her search for beautiful things." },
  { id: "iori-circe", a: "iori", b: "circe", type: "alliance", label: "Recruitable ally", sources: ["game-text", "articles"], where: "Rogue Caster's trial in Koishikawa", note: "Once Iori and Saber pass her trial, she agrees to help them." },
  { id: "circe-iori-pig", a: "circe", b: "iori", type: "conflict", directed: true, label: "Turns him into a pig", close: 3, sources: ["game-text"], where: "their first meeting in Chapter III, before the routes split", note: "Her porridge transforms him. Herbs he and Saber gather for her trial turn him back." },
  { id: "iori-sword-saint", a: "iori", b: "sword-saint", type: "bond", label: "The sword he wants to surpass", sources: ["game-text", "logbook"], where: "the battle with the great serpent, and his later memories", note: "Iori saw this sword as a child and means to surpass it with Musashi's style. The game does not name its wielder." },
  { id: "yagorou-iori", a: "yagorou", b: "iori", type: "conflict", directed: true, label: "Held him captive as a child", close: 3, sources: ["game-text"], where: "the opening tale, and Iori's last words in Entreat the Darkness", note: "The tale leaves the spared child unnamed. That it was Iori is read from his own memory of a night at the port when he should have died." },
  { id: "sword-saint-yagorou", a: "sword-saint", b: "yagorou", type: "conflict", directed: true, label: "Cut the gang down", sources: ["game-text"], where: "the opening tale", note: "A passing traveler killed all eighty-four. That this was the Sword Saint is read from Iori's memories of that night." },
  { id: "iori-li-shuwen", a: "iori", b: "li-shuwen", type: "conflict", label: "Tests his resolve", close: 3, sources: ["logbook"], note: "Fights Iori twice, then points him toward Shousetsu." },
  { id: "iori-gilgamesh", a: "iori", b: "gilgamesh", type: "alliance", label: "Wants him as a retainer", sources: ["logbook"], note: "The Boss advises Iori and presses him to enter his service." },
  { id: "iori-ototachibana", a: "iori", b: "ototachibana", type: "bond", label: "Tends his poison", sources: ["game-text", "articles"], where: "the night after the Yokosuka battle", note: "She comes to him in Kaya's form while he is ill. That she cures the bite is from the articles." },

  // Kaya, Saber and the spirit within Kaya.
  { id: "takeru-ototachibana", a: "takeru", b: "ototachibana", type: "family", label: "Spouses in life", sources: ["logbook", "material"], note: "Ototachibana was Takeru's wife." },
  { id: "kaya-ototachibana", a: "kaya", b: "ototachibana", type: "origin", label: "Possession", close: 1, sources: ["logbook", "material"], note: "Two people sharing one body. Kaya is the host; Ototachibana is the fifteenth Servant." },
  { id: "kaya-aria", a: "kaya", b: "aria", type: "bond", label: "Close friends", sources: ["logbook"], note: "They become close during the Ritual." },
  { id: "kaya-chiemon", a: "chiemon", b: "kaya", type: "conflict", directed: true, label: "Abducts her", sources: ["logbook", "game-text"], where: "the kidnapping and pursuit in Chapter III", note: "He and Lancer take Kaya from Iori's house, before the routes split, because she hosts the fifteenth Servant." },
  { id: "chiemon-ototachibana", a: "chiemon", b: "ototachibana", type: "conflict", directed: true, label: "Wants her as an offering", sources: ["game-text"], where: "his flight with Kaya in Chapter III", note: "He means to offer the fifteenth Servant to the vessel. He says Shousetsu sought her for the same use, but had told him only to confirm her arrival." },
  { id: "kaya-yui", a: "kaya", b: "yui", type: "bond", directed: true, label: "Tends her wounds", sources: ["game-text"], where: "Shousetsu's stay at Iori's house in Chapter IV", note: "Kaya herself, not Ototachibana, nurses Shousetsu before the routes split. She does so again in A Ray of Light." },
  { id: "kaya-musashi-teacher", a: "kaya", b: "musashi-teacher", type: "family", label: "Adoptive father", sources: ["articles"], note: "Musashi adopted Kaya before the Ogasawara family did." },

  // The two Musashi and their circle.
  { id: "musashi-two", a: "musashi-teacher", b: "musashi-berserker", type: "origin", label: "Counterparts, two worlds", sources: ["logbook", "material"], note: "Two separate people with one name, from different worlds." },
  { id: "musashi-kojirou", a: "musashi-teacher", b: "kojirou", type: "conflict", label: "Rivals", sources: ["logbook", "articles"], note: "The Logbook credits Iori's final technique to his father's rival." },
  { id: "musashi-codex", a: "musashi-teacher", b: "crimson-codex", type: "bond", label: "Companion, former owner", sources: ["game-text", "articles"], where: "the first morning at Iori's house", note: "Musashi left the grimoire to Iori. That it travelled with him is from the articles." },

  // Masters, Servants and retainers.
  { id: "zheng-are", a: "zheng", b: "are", type: "contract", label: "Second contract", route: ["light", "darkness"], sources: ["logbook", "game-text"], where: "Caster's night visit to Akasaka", note: "After each loses his partner. In Entreat the Darkness it ends when Caster dies; that version may depend on the earlier choice." },
  { id: "zheng-cai", a: "zheng", b: "cai-yulian", type: "alliance", label: "Serves him", sources: ["game-text", "logbook-index"], where: "her introduction to Iori", note: "A monk in Zheng's service whose people patrol Edo for him." },
  { id: "zheng-dorothea", a: "zheng", b: "dorothea", type: "bond", label: "Restores his resolve", route: "light", sources: ["logbook"], note: "She visits him after his defeat and her words renew his vow." },
  { id: "dorothea-giovanni", a: "dorothea", b: "giovanni", type: "alliance", label: "Attendant", sources: ["logbook", "game-text"], where: "his visit before the decisive battle", note: "Giovanni is Dorothea's attendant and brings her news of Shousetsu." },
  { id: "dorothea-yui", a: "dorothea", b: "yui", type: "conflict", label: "Takes her into custody", sources: ["logbook", "game-text"], where: "the aftermath of Rider's defeat", caveat: "Dorothea is alive at that point only if Iori helped her earlier.", note: "The Coyett family takes Shousetsu in on Dorothea's word." },
  { id: "chiemon-yui", a: "chiemon", b: "yui", type: "alliance", label: "Uneasy alliance", sources: ["logbook"], note: "Each treats the other as a pawn until Shousetsu ends it." },
  { id: "chiemon-souiken", a: "chiemon", b: "souiken", type: "teaching", label: "Taught him magecraft", sources: ["material"], note: "Souiken taught Chiemon the basics." },
  { id: "yui-souiken", a: "yui", b: "souiken", type: "origin", label: "Created her", sources: ["logbook", "material"], note: "Shousetsu is a homunculus made by Souiken." },
  { id: "yui-li-shuwen", a: "yui", b: "li-shuwen", type: "alliance", label: "Hired him", sources: ["logbook"], note: "She hires the Rogue Assassin, who comes to care about her goal." },
  { id: "yui-yasuhiro", a: "yui", b: "yasuhiro", type: "conflict", label: "Outwits him", sources: ["logbook"], note: "She and Rider stage a betrayal to take the vessel from him." },
  { id: "jeanne-yasuhiro", a: "jeanne", b: "yasuhiro", type: "conflict", label: "Kills him", route: "flames", sources: ["logbook", "game-text"], where: "the end of the fight at Kan'ei-ji", note: "Shown when Iori pursues Yasuhiro. In A Ray of Light he is found dead and the scene names no killer. Entreat the Darkness can follow either choice." },
  { id: "yasuhiro-takatoshi", a: "yasuhiro", b: "takatoshi", type: "family", label: "Brothers", sources: ["logbook"], note: "Takatoshi is the younger brother Yasuhiro meant to protect." },
  { id: "yasuhiro-takao", a: "yasuhiro", b: "takao", type: "alliance", label: "Secret arrangement", sources: ["logbook"], note: "She cooperates with the organizer in return for a promise." },
  { id: "takao-samson", a: "takao", b: "samson", type: "bond", label: "Calms him", sources: ["logbook"], note: "She quiets him, and he becomes Yoshiwara's guardian." },
  { id: "musashi-samson", a: "musashi-berserker", b: "samson", type: "alliance", label: "Defend Yoshiwara", sources: ["logbook", "material"], note: "The two Berserkers who guard Yoshiwara." },
  { id: "takao-yamabuki", a: "takao", b: "yamabuki", type: "bond", label: "Admirer", sources: ["game-text", "logbook-index"], where: "the search for Takao in Yoshiwara", note: "A courtesan of the same house who is devoted to Takao and fears for her." },
  { id: "yoshinaka-ushi-gozen", a: "yoshinaka", b: "ushi-gozen", type: "conflict", label: "Hunts the Evil Ogre", sources: ["logbook"], note: "Yoshinaka pursues Rider as an ogre with a grudge against the world." },
  { id: "yoshinaka-jeanne", a: "yoshinaka", b: "jeanne", type: "conflict", label: "Hunts her as a cohort", sources: ["logbook"], note: "He also pursues Lancer, as the ogre's cohort." },
  { id: "cu-gilgamesh", a: "cu-chulainn", b: "gilgamesh", type: "conflict", label: "Instant dislike", sources: ["logbook"], note: "He takes against the Boss at their first meeting." },

  // Evidence-backed additions from the relationship audit.
  {"id": "saburou-iori-poison", "a": "saburou", "b": "iori", "type": "conflict", "directed": true, "close": 3, "label": "Poisons him", "sources": ["game-text"], "where": "After the Yokosuka battle (20340/0032, 20077/1786 and 5758)", "note": "Iori nearly dies from snake venom attributed to Assassin. The aftermath establishes the poisoning; the exact moment of the bite is not shown."},
  {"id": "takeru-kaya-rescue", "a": "takeru", "b": "kaya", "type": "bond", "directed": true, "label": "Helps rescue her", "sources": ["game-text"], "where": "Chapter III, Kaya\u2019s abduction (20340/0045 and 0050)", "note": "Saber rushes with Iori to rescue Kaya and returns with them after her rescue. His exact motive is not stated in these summaries."},

  // Route endings.
  { id: "iori-chiemon-flames", a: "iori", b: "chiemon", type: "conflict", label: "Final battle", route: "flames", sources: ["logbook", "game-text"], where: "the top of Edo Castle", note: "Chiemon fuses with the vessel. Iori and Saber bring him down." },
  { id: "chiemon-jeanne-flames", a: "chiemon", b: "jeanne", type: "conflict", directed: true, label: "Sacrifices her", route: "flames", sources: ["logbook", "game-text"], where: "the top of Edo Castle", note: "He orders Lancer to become the offering that opens his gate of hell, and she obeys." },
  { id: "dorothea-saburou-flames", a: "dorothea", b: "saburou", type: "conflict", directed: true, label: "Dies stopping him", route: "flames", sources: ["logbook"], note: "She faces the transformed Assassin alone and sinks him at the cost of her life, by Giovanni's account." },
  { id: "dorothea-saburou-light", a: "dorothea", b: "saburou", type: "conflict", directed: true, label: "Stops him with Iori's help", route: "light", sources: ["game-text"], where: "the fight with Assassin at Yokosuka", note: "She survives, but is out of the Ritual." },
  { id: "chiemon-yui-light", a: "chiemon", b: "yui", type: "conflict", directed: true, label: "Wounds her fatally", route: "light", sources: ["logbook", "game-text"], where: "his attack at Senso-ji", note: "She takes the fire he aims at Iori, and the burns do not heal." },
  { id: "iori-yui-darkness", a: "yui", b: "iori", type: "conflict", directed: true, label: "Loses her faith in him", route: "darkness", sources: ["logbook"], note: "She reaches Senso-ji, overhears his refusal and sees that the light she saw in him was not there." },
  { id: "iori-chiemon-darkness", a: "chiemon", b: "iori", type: "conflict", directed: true, label: "Flees from him", route: "darkness", sources: ["game-text"], where: "the interrupted talk before the vessel", note: "Chiemon comes for the vessel, sees what Iori is hiding and runs." },
  { id: "iori-takeru-darkness", a: "iori", b: "takeru", type: "conflict", label: "Final duel", route: "darkness", sources: ["logbook"], note: "Iori refuses to destroy the vessel, and Saber strikes him down." },
  { id: "iori-yui-light", a: "iori", b: "yui", type: "alliance", label: "Fights beside him", route: "light", sources: ["logbook"], note: "She shields Iori and helps recover the vessel at the cost of her life." },
  { id: "iori-zheng-light", a: "iori", b: "zheng", type: "conflict", label: "Fight for the vessel", route: "light", sources: ["logbook"], note: "Zheng and Caster take the vessel and are defeated." },
  { id: "kaya-jeanne-flames", a: "jeanne", b: "kaya", type: "conflict", label: "Abducts her again", directed: true, route: "flames", sources: ["logbook"], note: "On Chiemon's order Lancer takes Kaya to Edo Castle." },
  { id: "chiemon-are-darkness", a: "chiemon", b: "are", type: "conflict", label: "Destroy each other", route: "darkness", sources: ["logbook", "game-text"], where: "the events after Iori's refusal", note: "Their duel costs Zheng his second contract. Chapter summaries place it after Iori's refusal." },

  // Downloadable episodes.
  {"id": "ibuki-takeru-aid", "a": "ibuki", "b": "takeru", "type": "alliance", "directed": true, "label": "Offers her aid", "sources": ["game-text"], "where": "DLC 1, her visit after the championship (20340/1104)", "note": "Ibuki offers help to both Iori and Saber. This is the later offer of aid, not a tournament victory scenario.", "dlc": 1},
  { id: "gilgamesh-ibuki", a: "gilgamesh", b: "ibuki", type: "conflict", label: "Sealed her away", dlc: 1, sources: ["game-text", "articles"], where: "Ibuki-Douji's entrance at the championship", note: "The Boss seals her and builds the tournament to drain her power." },
  { id: "yasuhiro-ibuki", a: "yasuhiro", b: "ibuki", type: "origin", label: "Summoned her", dlc: 1, sources: ["game-text", "articles"], where: "Yasuhiro's side of the championship", note: "He calls her but cannot control her." },
  { id: "saburou-ibuki", a: "saburou", b: "ibuki", type: "bond", label: "Rescued him", dlc: 1, sources: ["articles"], note: "She once brought him back to the human world; he calls her elder sister." },
  { id: "iori-ibuki", a: "iori", b: "ibuki", type: "alliance", label: "Offers her help", dlc: 1, sources: ["game-text", "articles"], where: "her visit after the championship", note: "After the tournament she offers Iori and Saber her help." },
  { id: "iori-munenori", a: "iori", b: "munenori", type: "alliance", label: "Joint investigation", dlc: 2, sources: ["official-dlc"], note: "Attacks Iori, apologizes, then offers to help find the street killer." },
  { id: "sukenoshin-munenori", a: "sukenoshin", b: "munenori", type: "bond", label: "Good friends", dlc: 2, sources: ["official-dlc"], note: "The official page calls them good friends." },
  { id: "munenori-musashi", a: "munenori", b: "musashi-berserker", type: "conflict", label: "Old duel, another world", dlc: 2, sources: ["official-dlc"], note: "They fought to the death in another world. This is the female Musashi." },
  { id: "yui-zhao-yun", a: "yui", b: "zhao-yun", type: "alliance", label: "Partners", dlc: 3, sources: ["official-dlc"], note: "Turned into a child, Shousetsu chooses to partner with Rogue Rider." },
  { id: "yui-kishimojin", a: "yui", b: "kishimojin", type: "bond", label: "Turned her into a child", dlc: 3, sources: ["game-text", "articles"], where: "the reunion in Iriya", note: "Meant as affection. Shousetsu offers to anchor her, but Kishimojin lets her go." },
  { id: "iori-kishimojin", a: "iori", b: "kishimojin", type: "alliance", label: "Becomes her anchor", dlc: 3, sources: ["game-text"], where: "the reunion in Iriya", note: "She asks Iori to keep her in this world so she can watch over Shousetsu from afar." },
  { id: "zhao-yun-kishimojin", a: "zhao-yun", b: "kishimojin", type: "conflict", label: "Took his young prince", dlc: 3, sources: ["official-dlc", "game-text"], where: "the fight in Iriya", note: "He fights her to free the young prince Liu Shan." },
];
