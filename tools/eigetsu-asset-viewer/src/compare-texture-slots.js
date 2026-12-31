// SPDX-License-Identifier: GPL-3.0-only
// Adapter contract: descriptor.bytes is a conservative upper bound for every CPU/GPU allocation retained by its handle.
// resolve/assign rejection must mean no allocation remains. If that cannot be guaranteed, the reservation is quarantined.
// assign must return a unique handle with a callable dispose; fulfillment of dispose confirms all retained bytes were released.
// Integration boundary: this module owns accounting and ordering only; browser, renderer, GPU, and game adapters are external.
export const COMPARE_TEXTURE_SLOTS = Object.freeze(["A", "B"]);
export const TEXTURE_EVIDENCE = Object.freeze(["complete", "partial", "unresolved"]);
const validSlot = slot => { if (!COMPARE_TEXTURE_SLOTS.includes(slot)) throw new TypeError("Unknown compare texture slot."); };
const safeBytes = n => Number.isSafeInteger(n) && n >= 0;
const empty = () => ({generation:0,identity:null,current:null,pending:null,controller:null,status:"unresolved",label:"unresolved",detail:"No texture assignment."});
const getThen = value => {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") return null;
  const then = value.then;
  return typeof then === "function" ? then : null;
};
const adopt = (value, then) => new Promise((resolve,reject) => {
  let settled = false;
  const ok = result => { if (!settled) { settled = true; resolve({value:result}); } };
  const fail = error => { if (!settled) { settled = true; reject(error); } };
  try { then.call(value, ok, fail); } catch (error) { fail(error); }
});
export class CompareTextureSlots {
  constructor({resolve,assign,budgetBytes,onChange=()=>{}}={}) {
    if(typeof resolve!=="function"||typeof assign!=="function") throw new TypeError("resolve and assign adapters are required.");
    if(!safeBytes(budgetBytes)) throw new TypeError("A non-negative integer texture budget is required.");
    if(typeof onChange!=="function") throw new TypeError("onChange must be a function.");
    this.resolve=resolve; this.assign=assign; this.budgetBytes=budgetBytes; this.onChange=onChange;
    this.slots=Object.fromEntries(COMPARE_TEXTURE_SLOTS.map(x=>[x,empty()]));
    this.ledger=new Map(); this.claimed=new WeakSet(); this.disposed=false; this.waiters=new Set(); this.nextId=0;
  }
  usedBytes(){let n=0;for(const e of this.ledger.values())if(e.state!=="removed")n+=e.bytes;return n;}
  state(slot){validSlot(slot);const s=this.slots[slot],held=[...this.ledger.values()].filter(e=>e.slot===slot&&e.state==="reserved").reduce((n,e)=>n+e.bytes,0),quarantined=[...this.ledger.values()].filter(e=>e.slot===slot&&e.state==="quarantined");return{slot,generation:s.generation,identity:s.identity,status:s.status,label:s.label,detail:s.detail,currentStatus:s.current?.evidence??"unresolved",currentBytes:s.current?.bytes??0,pendingStatus:s.pending?"uploading":(held?"waiting":"none"),pendingBytes:s.pending?.bytes??held,retained:s.current!==null,reservedBytes:held,quarantineCount:quarantined.length,quarantineBytes:quarantined.reduce((n,e)=>n+e.bytes,0),usedBytes:this.usedBytes()};}
  emit(){if(this.disposed)return;for(const slot of COMPARE_TEXTURE_SLOTS){try{this.onChange(this.state(slot));}catch{}}}
  live(slot,g,id){const s=this.slots[slot];return !this.disposed&&s.generation===g&&s.identity===id;}
  wake(){for(const w of [...this.waiters])w();}
  waitForChange(signal){return new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;this.waiters.delete(finish);signal?.removeEventListener("abort",finish);resolve();};this.waiters.add(finish);signal?.addEventListener("abort",finish,{once:true});if(signal?.aborted)finish();});}
  reserve(slot,g,bytes){const e={id:++this.nextId,slot,generation:g,bytes,state:"reserved",handle:null,dispose:null};this.ledger.set(e.id,e);return e;}
  remove(e){if(!e||e.state==="removed")return;e.state="removed";this.ledger.delete(e.id);this.wake();this.emit();}
  quarantine(e){if(!e||e.state==="removed")return;e.state="quarantined";this.wake();this.emit();}
  beginCleanup(e){
    if(!e||e.state==="removed"||e.state==="quarantined")return;
    e.state="retiring";
    let result;
    try { result=e.dispose.call(e.handle); } catch { this.quarantine(e); return; }
    let then;
    try { then=getThen(result); } catch { this.quarantine(e); return; }
    if(!then){this.remove(e);return;}
    let completion;
    try { completion=adopt(result,then); } catch { this.quarantine(e); return; }
    completion.then(()=>this.remove(e),()=>this.quarantine(e));
  }
  detach(s){const e=s.current?.entry;s.current=null;return e;}
  cancelCommitted(s){const c=s.controller;s.controller=null;s.pending=null;for(const e of this.ledger.values())if(e.slot===s.slot&&e.generation===s.generation&&e.state==="reserved")e.state="cancelled";return c;}
  mayReclaim(slot,needed){let total=0;for(const e of this.ledger.values())if(e.slot===slot&&(e.state==="cancelled"||e.state==="retiring"))total+=e.bytes;return total>=needed;}
  async select(slot,identity){
    validSlot(slot);if(this.disposed)throw new Error("Texture slot manager is disposed.");if(typeof identity!=="string"||!identity)throw new TypeError("A stable selection identity is required.");
    const s=this.slots[slot],oldController=s.controller,oldEntry=null;
    for(const e of this.ledger.values())if(e.slot===slot&&e.generation===s.generation&&e.state==="reserved")e.state="cancelled";
    const generation=++s.generation;s.identity=identity;s.pending=null;
    const c=new AbortController();s.controller=c;
    s.status=s.current?"retained":"unresolved";s.label=s.current?.evidence??"unresolved";
    s.detail=s.current?"Existing assignment retained while the new selection resolves.":"Resolving texture evidence.";
    if(oldEntry)this.beginCleanup(oldEntry);
    oldController?.abort();
    if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
    this.emit();if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
    let entry=null;
    try {
      const produced=this.resolve({slot,identity,generation,signal:c.signal});
      let raw;
      try { const then=getThen(produced); raw=then?(await adopt(produced,then)).value:produced; }
      catch(error){throw error;}
      if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
      if(raw==null)return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved"});
      let d;
      try {
        const id=raw.identity,bytes=raw.bytes,evidence=raw.evidence,detail=raw.detail,payload=raw.payload,hasPayload="payload"in raw;
        if(id!==identity||!safeBytes(bytes)||bytes===0||!TEXTURE_EVIDENCE.includes(evidence)||evidence==="unresolved"||typeof detail!=="string"||!hasPayload)throw Error();
        d=Object.freeze({identity:id,bytes,evidence,detail,payload});
      } catch { if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"descriptor"},"Invalid texture descriptor; assignment was refused."); }
      if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
      if(d.bytes>this.budgetBytes)return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"capacity"},"Texture descriptor exceeds the configured capacity budget.");
      while(this.usedBytes()+d.bytes>this.budgetBytes){
        if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
        const deficit=this.usedBytes()+d.bytes-this.budgetBytes;
        if(!this.mayReclaim(slot,deficit))return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"capacity"},"No same-slot pending release can satisfy the capacity request; clear this pane's texture first to release its retained assignment.");
        const changed=this.waitForChange(c.signal);
        s.pending=null;s.status=s.current?"retained":"waiting";s.label=s.current?.evidence??"unresolved";s.detail="Waiting for same-slot capacity release.";
        this.emit();
        if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
        if(this.usedBytes()+d.bytes<=this.budgetBytes){this.wake();continue;}
        if(!this.mayReclaim(slot,this.usedBytes()+d.bytes-this.budgetBytes)){this.wake();continue;}
        await changed;
      }
      if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
      entry=this.reserve(slot,generation,d.bytes);s.pending={bytes:d.bytes,generation,evidence:d.evidence};
      s.status="pending";s.label=d.evidence;s.detail=d.detail;this.emit();
      if(!this.live(slot,generation,identity)){this.remove(entry);return{status:"stale"};}
      let producedHandle;
      try {
        producedHandle=this.assign({slot,identity,generation,descriptor:d,signal:c.signal});
        let then;try{then=getThen(producedHandle);}catch(error){this.quarantine(entry);return this.live(slot,generation,identity)?this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"handle"},"Assignment result could not be inspected; reserved capacity was quarantined."):{status:"stale"};}
        if(then)producedHandle=(await adopt(producedHandle,then)).value;
      } catch(error) {
        // Adapter contract extension: an explicit quarantine error means cleanup
        // was attempted but one or more allocations could not be confirmed free.
        if(error?.quarantine===true)this.quarantine(entry);else this.remove(entry);
        if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
        return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"assignment"},"Texture assignment failed: "+(error?.message??String(error)));
      }
      if(!this.live(slot,generation,identity)){
        let disposer;try{disposer=producedHandle&&typeof producedHandle==="object"?producedHandle.dispose:null;}catch{this.quarantine(entry);return{status:"stale"};}
        if(typeof disposer!=="function"){if(producedHandle!=null)this.quarantine(entry);else this.remove(entry);return{status:"stale"};}
        if(this.claimed.has(producedHandle)){this.remove(entry);return{status:"stale"};}
        this.claimed.add(producedHandle);entry.handle=producedHandle;entry.dispose=disposer;this.beginCleanup(entry);return{status:"stale"};
      }
      let disposer;
      try { disposer=producedHandle&&typeof producedHandle==="object"?producedHandle.dispose:null; }
      catch { this.quarantine(entry);return this.live(slot,generation,identity)?this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"handle"},"Handle disposal capability threw; reserved capacity was quarantined."):{status:"stale"}; }
      if(!this.live(slot,generation,identity)){
        if(producedHandle!=null&&typeof disposer==="function"&&!this.claimed.has(producedHandle)){
          this.claimed.add(producedHandle);entry.handle=producedHandle;entry.dispose=disposer;this.beginCleanup(entry);
        }else if(producedHandle!=null&&!this.claimed.has(producedHandle))this.quarantine(entry);
        else this.remove(entry);
        return{status:"stale"};
      }
      if(!producedHandle||typeof producedHandle!=="object"||typeof disposer!=="function"||this.claimed.has(producedHandle)){
        if(producedHandle!=null&&!this.claimed.has(producedHandle))this.quarantine(entry);else this.remove(entry);
        if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
        return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"handle"},"Assignment adapter returned an invalid or already-owned handle.");
      }
      this.claimed.add(producedHandle);
      const prev=this.detach(s);
      s.current={bytes:d.bytes,handle:producedHandle,identity,evidence:d.evidence,entry};
      entry.handle=producedHandle;entry.dispose=disposer;entry.state="current";
      s.pending=null;s.controller=null;s.status=d.evidence;s.label=d.evidence;s.detail=d.detail;
      if(prev)this.beginCleanup(prev);
      if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
      this.emit();
      return this.live(slot,generation,identity)?{status:s.status}:{status:"stale"};
    } catch(error) {
      if(entry)this.remove(entry);
      if(!this.live(slot,generation,identity)){this.emit();return{status:"stale"};}
      return this.finish(slot,generation,identity,{status:s.current?"retained":"unresolved",reason:"resolve"},"Texture resolution failed: "+(error?.message??String(error)));
    }
  }
  finish(slot,g,identity,result,detail){
    if(!this.live(slot,g,identity))return{status:"stale"};
    const s=this.slots[slot];s.pending=null;s.controller=null;s.status=s.current?"retained":"unresolved";s.label=s.current?.evidence??"unresolved";
    if(detail)s.detail=detail;else if(!s.current)s.detail="Resolver returned no verified texture descriptor.";
    this.emit();return this.live(slot,g,identity)?result:{status:"stale"};
  }
  clear(slot,detail="Texture assignment cleared."){
    validSlot(slot);if(this.disposed)return;const s=this.slots[slot],controller=s.controller,entry=this.detach(s);
    ++s.generation;s.identity=null;s.pending=null;s.controller=null;s.status="unresolved";s.label="unresolved";s.detail=detail;
    for(const e of this.ledger.values())if(e.slot===slot&&e.generation<s.generation&&e.state==="reserved")e.state="cancelled";
    if(entry)this.beginCleanup(entry);controller?.abort();this.wake();this.emit();
  }
  dispose(){
    if(this.disposed)return;this.disposed=true;
    const cleanup=[];
    for(const slot of COMPARE_TEXTURE_SLOTS){const s=this.slots[slot],controller=s.controller,entry=this.detach(s);s.controller=null;s.pending=null;++s.generation;s.identity=null;s.status="unresolved";s.label="unresolved";cleanup.push([controller,entry]);}
    this.wake();
    for(const [controller,entry] of cleanup){if(entry)this.beginCleanup(entry);controller?.abort();}
  }
}
