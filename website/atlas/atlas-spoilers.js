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

// Explicitly permitted introductory identities. Everything else is withheld by
// default, including future additions to the full character catalogue.
const known = {
  iori:["iori","Miyamoto Iori","Iori","Saber's Master","master","MI",[]],
  zheng:["zheng","Zheng Chenggong","Zheng","Archer's Master","master","ZC",[]],
  chiemon:["chiemon","Chiemon","Chiemon","Lancer's Master","master","Ch",[]],
  yui:["yui","Yui Shousetsu","Shousetsu","Rider's Master","master","YS",["Yui Shosetsu"]],
  yasuhiro:["yasuhiro","Tsuchimikado Yasuhiro","Yasuhiro","Caster's Master","master","TY",[]],
  dorothea:["dorothea","Dorothea Coyett","Dorothea","Assassin's Master","master","DC",[]],
  takao:["takao","Takao Dayu","Takao","Associated with Berserker","master","TD",[]],
  kaya:["kaya","Kaya","Kaya","Iori's sister","story","K",[]],
  "musashi-teacher":["iori-teacher","Iori's teacher","Teacher","Swordsman","past","IT",[]],
  "crimson-codex":["crimson-codex","Crimson Codex","Crimson Codex","Living grimoire","story","Cx",[]],
  sukenoshin:["sukenoshin","Arai Sukenoshin","Sukenoshin","Constable","story","AS",[]],
  // Servant true names, alternate identities, initials, aliases and personal
  // histories are deliberately not copied into the presentation catalogue.
  takeru:["class-saber","Saber","Saber","Servant","servant","S",[]],
  "zhou-yu":["class-archer","Archer","Archer","Servant","servant","A",[]],
  jeanne:["class-lancer","Lancer","Lancer","Servant","servant","L",[]],
  "ushi-gozen":["class-rider","Rider","Rider","Servant","servant","R",[]],
  are:["class-caster","Caster","Caster","Servant","servant","C",[]],
  saburou:["class-assassin","Assassin","Assassin","Servant","servant","As",[]],
  "musashi-berserker":["class-berserker","Berserker","Berserker","Servant","servant","B",[]],
  yoshinaka:["rogue-saber","Rogue Saber","Rogue Saber","Rogue Servant","rogue","RS",[]],
  arjuna:["rogue-archer","Rogue Archer","Rogue Archer","Rogue Servant","rogue","RA",[]],
  "cu-chulainn":["rogue-lancer","Rogue Lancer","Rogue Lancer","Rogue Servant","rogue","RL",[]],
  aria:["rogue-rider","Rogue Rider","Rogue Rider","Rogue Servant","rogue","RR",[]],
  circe:["rogue-caster","Rogue Caster","Rogue Caster","Rogue Servant","rogue","RC",[]],
  "li-shuwen":["rogue-assassin","Rogue Assassin","Rogue Assassin","Rogue Servant","rogue","RAs",[]],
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
  const relationships=introductory.flatMap(([key,label,note],index)=>{
    const original=full.RELATIONSHIPS.find(e=>e.id===key);
    // Fail closed if a source changes scope or either endpoint is no longer
    // explicitly permitted. Do not extend the safe graph from later data.
    if(!original||original.route||original.dlc||original.scenario||!known[original.a]||!known[original.b])return [];
    return [{id:"intro-"+(index+1),a:ids.get(original.a),b:ids.get(original.b),type:key.startsWith("contract-")?"contract":key==="iori-kaya"?"family":"teaching",label,note,sources:["introductory"]}];
  });
  return {
    CHARACTERS:characters, RELATIONSHIPS:relationships, ROUTES:{},
    GROUPS:{pair:full.GROUPS.pair,rogue:full.GROUPS.rogue,story:full.GROUPS.story,past:full.GROUPS.past,hidden:{name:"Hidden characters",kinds:[]}},
    MARKS:full.MARKS,
    RELATION_TYPES:{...full.RELATION_TYPES,contract:"Ritual pairing"},
    SOURCES:{introductory:{title:"Introductory character roles; detailed evidence is withheld",level:"Introductory overview"}},
  };
}


// Deliberate introductory placement: seven publicly presented ritual pairings,
// with Iori's three introductory household/teaching links. Independent groups
// are separated without inventing any inter-faction relationship.
export function introductoryLayout(characters,relationships,{aspect=1.6}={}) {
  const position=new Map(),degree=new Map(),radii=new Map();
  for(const edge of relationships)for(const id of [edge.a,edge.b])degree.set(id,(degree.get(id)||0)+1);
  const compact=aspect<.9;
  const at=(id,x,y)=>{if(degree.has(id))position.set(id,{x,y});};
  const center=compact?{x:0,y:-250}:{x:0,y:0};
  at("iori",center.x,center.y);
  at("class-saber",center.x+(compact?88:128),center.y);
  at("kaya",center.x-(compact?88:128),center.y);
  at("iori-teacher",center.x,center.y-(compact?94:124));
  at("crimson-codex",center.x,center.y+(compact?94:124));
  const pairs=relationships.filter(e=>e.type==="contract"&&e.a!=="iori"&&e.b!=="iori");
  const centers=compact?[[-140,-16],[140,-16],[-140,122],[140,122],[-140,260],[140,260]]:
    [[-430,-215],[0,-322],[430,-215],[-430,215],[0,322],[430,215]];
  pairs.forEach((edge,index)=>{
    const [x,y]=centers[index]||[0,0];
    if(compact){at(edge.a,x-53,y);at(edge.b,x+53,y);}
    else{at(edge.a,x-58,y);at(edge.b,x+58,y);}
  });
  for(const [id,n] of degree)radii.set(id,n>1?36:27);
  return {position,degree,radii};
}
