// SPDX-License-Identifier: GPL-3.0-only
// Fail-closed presentation projection. This is not a security boundary: a
// static site necessarily supplies the full dataset to the browser.
import * as full from "./atlas-data.js";

export const SPOILER_PREFERENCE = "eigetsu-atlas-spoilers";
export function readSpoilerProtection(win) {
  if(new URLSearchParams(win.location.search).get("spoilers")==="safe")return true;
  // Session fallback takes precedence only if a persistent write previously failed.
  try {
    const fallback=win.sessionStorage.getItem(SPOILER_PREFERENCE);
    if(fallback==="safe"||fallback==="full")return fallback!=="full";
  } catch { /* storage unavailable */ }
  try { return win.localStorage.getItem(SPOILER_PREFERENCE)!=="full"; }
  catch { return true; }
}
export function saveSpoilerProtection(win, protect) {
  const value=protect?"safe":"full";
  try {
    win.localStorage.setItem(SPOILER_PREFERENCE,value);
    if(win.localStorage.getItem(SPOILER_PREFERENCE)===value){
      try { win.sessionStorage.removeItem(SPOILER_PREFERENCE); } catch { /* no session storage */ }
      return true;
    }
  } catch { /* use session fallback */ }
  try { win.sessionStorage.setItem(SPOILER_PREFERENCE,value);return win.sessionStorage.getItem(SPOILER_PREFERENCE)===value; }
  catch { return false; }
}

// Explicitly permitted pre-release official character profiles and announcements. Everything else is withheld by
// default, including future additions to the full character catalogue.
const known = {
  iori:["iori","Miyamoto Iori","Iori","Saber's Master","master","MI",[]],
  zheng:["zheng","Zheng Chenggong","Zheng","Archer's Master","master","ZC",[]],
  chiemon:["chiemon","Chiemon","Chiemon","Lancer's Master","master","Ch",[]],
  yui:["yui","Yui Shousetsu","Shousetsu","Rider's Master","master","YS",["Yui Shosetsu"]],
  yasuhiro:["yasuhiro","Tsuchimikado Yasuhiro","Yasuhiro","Caster's Master","master","TY",[]],
  dorothea:["dorothea","Dorothea Coyett","Dorothea","Assassin's Master","master","DC",[]],
  takao:["takao","Takao Dayu","Takao","Associated with Berserker","master","TD",[]],
  kaya:["kaya","Ogasawara Kaya","Kaya","Iori's sister","story","K",[]],
  "musashi-teacher":["iori-teacher","Miyamoto Musashi (Iori’s teacher)","Teacher Musashi","Swordsman","past","IT",[]],
  "crimson-codex":["crimson-codex","Crimson Codex","Crimson Codex","Living grimoire","story","Cx",[]],
  // True names only when explicitly given in prerelease official material.
  // All other class labels and permitted names are deliberately spelled out.
  takeru:["class-saber","Saber","Saber","Servant","servant","S",[]],
  "zhou-yu":["class-archer","Archer","Archer","Servant","servant","A",[]],
  jeanne:["class-lancer","Lancer","Lancer","Servant","servant","L",[]],
  "ushi-gozen":["class-rider","Rider","Rider","Servant","servant","R",[]],
  are:["class-caster","Caster","Caster","Servant","servant","C",[]],
  saburou:["class-assassin","Assassin","Assassin","Servant","servant","As",[]],
  "musashi-berserker":["class-berserker","Miyamoto Musashi","Musashi (Berserker)","Berserker-class Servant","servant","B",["Berserker"]],
  yoshinaka:["rogue-saber","Rogue Saber","Rogue Saber","Rogue Servant","rogue","RS",[]],
  arjuna:["rogue-archer","Arjuna","Arjuna","Rogue Archer","rogue","RA",["Rogue Archer"]],
  "cu-chulainn":["rogue-lancer","Cú Chulainn","Cú Chulainn","Rogue Lancer","rogue","RL",["Rogue Lancer"]],
  aria:["rogue-rider","Tamamo Aria","Aria","Rogue Rider","rogue","RR",["Rogue Rider"]],
  circe:["rogue-caster","Circe","Circe","Rogue Caster","rogue","RC",["Rogue Caster"]],
  "li-shuwen":["rogue-assassin","Li Shuwen","Li Shuwen","Rogue Assassin","rogue","RAs",["Rogue Assassin"]],
  samson:["rogue-berserker","Rogue Berserker","Rogue Berserker","Rogue Servant","rogue","RB",[]],
  gilgamesh:["boss-person","Boss","Boss","Character","story","?",[]],
};

// Only these premises are allowed here. No full evidence fields, source
// locators, branch labels, or relationship outcomes are inherited.
const introductory = [
  ["contract-saber","Ritual pairing","Iori and Saber are presented as a Master and Servant pair."],
  ["contract-archer","Ritual pairing","Zheng and Archer are presented as a Master and Servant pair."],
  ["contract-lancer","Ritual pairing","Chiemon and Lancer are presented as a Master and Servant pair."],
  ["contract-rider","Ritual pairing","Shousetsu and Rider are presented as a Master and Servant pair."],
  ["contract-caster","Ritual pairing","Yasuhiro and Caster are presented as a Master and Servant pair."],
  ["contract-assassin","Ritual pairing","Dorothea and Assassin are presented as a Master and Servant pair."],
  ["contract-berserker","Ritual pairing","Takao and Berserker are presented together; details are withheld."],
  ["iori-kaya","Siblings","Kaya is Iori's sister."],
  ["iori-musashi-teacher","Teacher","Iori learned swordsmanship from his teacher."],
  ["iori-codex","Magecraft instruction","The Crimson Codex teaches Iori magecraft."],
];

// Local hash-checked portrait crops for previously promoted appearances.
// Rider is deliberately omitted pending a comparison of the precise crop
// against the original black-armour artwork. No user-picked images qualify.
const promotedPortraits=new Set(["iori","zheng","chiemon","yui","yasuhiro","dorothea","takao","kaya","crimson-codex","takeru","zhou-yu","jeanne","are","saburou","musashi-berserker","yoshinaka","arjuna","cu-chulainn","aria","circe","li-shuwen","samson","gilgamesh"]);

export function createSpoilerSafeCatalogue() {
  const ids=new Map();
  let hidden=0;
  const characters=full.CHARACTERS.map(c=>{
    const item=known[c.id];
    if(!item){
      const id="hidden-character-"+(++hidden);
      ids.set(c.id,id);
      return {id,name:"Hidden character "+hidden,short:"Hidden character "+hidden,role:"Story details withheld",kind:"story",initials:"?",aliases:[],masked:true};
    }
    const [id,name,short,role,kind,initials,aliases]=item;
    ids.set(c.id,id);
    return {id,name,short,role,kind,initials,aliases:[...aliases]};
  });
  const reviewed=new Map(introductory.map(([key,label,note])=>[key,{label,note}]));
  const recordIds=new Map();
  // Preserve every Shared Story record and its endpoints, even if its
  // description/type is withheld. No later story or DLC record is mounted.
  const relationships=full.RELATIONSHIPS.filter(e=>!e.route&&!e.dlc&&!e.scenario).map((original,index)=>{
    const id="safe-record-"+(index+1);
    recordIds.set(original.id,id);
    const entry=known[original.a]&&known[original.b]?reviewed.get(original.id):null;
    const type=entry?(original.id.startsWith("contract-")?"contract":original.id==="iori-kaya"?"family":"teaching"):"interaction";
    return {id,a:ids.get(original.a),b:ids.get(original.b),type,label:entry?.label??"Hidden relationship",
      note:entry?.note??"Relationship details are concealed by spoiler protection.",
      sources:[entry?"introductory":"withheld"],protected:!entry};
  });
  return {
    CHARACTERS:characters, RELATIONSHIPS:relationships, ROUTES:{},
    GROUPS:{pair:full.GROUPS.pair,rogue:full.GROUPS.rogue,story:full.GROUPS.story,past:full.GROUPS.past,hidden:{name:"Hidden characters",kinds:[]}},
    MARKS:full.MARKS,
    RELATION_TYPES:{...full.RELATION_TYPES,contract:"Ritual pairing",interaction:"Hidden relationship"},
    SOURCES:{introductory:{title:"Introductory character roles; detailed evidence is withheld",level:"Introductory overview"},
      withheld:{title:"Sources withheld",level:"Spoiler protection"}},
    geometry:{characterIds:ids,recordIds,portraitIds:new Map([...promotedPortraits].map(id=>[id,ids.get(id)]))},
  };
}


// Geometry is calculated from the unchanged full dataset and remapped to
// opaque display IDs. The full graph therefore keeps exactly the same
// positions, sizes, degree counts and parallel-edge routing after protection.
export function projectLayout(layout,geometry) {
  const remap=map=>new Map([...map].map(([id,value])=>[geometry.characterIds.get(id),value]));
  return {position:remap(layout.position),degree:remap(layout.degree),radii:remap(layout.radii)};
}
export function projectBends(bends,geometry) {
  return new Map([...bends].map(([id,value])=>[geometry.recordIds.get(id),value]));
}
