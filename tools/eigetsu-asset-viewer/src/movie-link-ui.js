// SPDX-License-Identifier: GPL-3.0-only
import {readMovieLink,movieIdentity,sameMovieIdentity,checkMovieHandle,makeMovieLink} from "./movie-links.js";
import {folderPermission} from "./folder-store.js";

// The catalog owns the label. Only the user can associate it with a file.
export function createMovieLinkUI({root=document,store,entry,changed,openMovie,discardMovie}) {
  const q=id=>root.querySelector("#"+id);
  let link=null, persistent=false, loading=true, busy=false, message="";
  let draft=null, attempt=0, dialogOpen=false, inputAttempt=null, reopenRequest=null;
  const notify=()=>changed();
  const ready=store.loadMovieLink(entry.id).then(value=>{
    link=readMovieLink(value);
    if(link?.catalogId!==entry.id)link=null;
    persistent=!!link;
  }).catch(()=>{message="Browser storage is unavailable. Links can be kept for this page only.";})
    .finally(()=>{loading=false;notify();});
  function state(){return {link,persistent,loading,busy,message};}
  function invalidate(){
    attempt++;draft=null;inputAttempt=null;q("movie-link-save").disabled=true;
    return attempt;
  }
  function close(){
    dialogOpen=false;invalidate();q("movie-link-dialog").close();
  }
  function dialog(){
    if(loading||busy)return;
    invalidate();dialogOpen=true;
    q("movie-link-name").value=link?.label??entry.name;
    q("movie-link-file").textContent="No movie selected.";
    q("movie-link-file").classList.remove("px-warn");
    q("movie-link-save").disabled=true;
    q("movie-link-dialog").showModal();
  }
  async function accept(file,handle,token){
    if(token!==attempt||!dialogOpen)return;
    draft=null;q("movie-link-save").disabled=true;
    q("movie-link-file").classList.remove("px-warn");
    q("movie-link-file").textContent="Checking the selected file locally...";
    try{
      const identity=await movieIdentity(file);
      let different=false;
      if(link?.handle&&handle){
        try{different=!await checkMovieHandle(link,handle);}catch{}
      }
      if(token!==attempt||!dialogOpen)return;
      draft={identity,handle};
      q("movie-link-file").textContent=identity.name+" · "+identity.size+" bytes · user-selected, unverified"+
        (different?" · Different file or folder. Linking will replace the bookmark.":"");
      // A different file or folder reads as a warning, not grey text.
      q("movie-link-file").classList.toggle("px-warn",different);
      q("movie-link-save").disabled=false;
    }catch(error){
      if(token===attempt)q("movie-link-file").textContent=error.message||"Could not read this file.";
    }
  }
  q("movie-link-close").addEventListener("click",()=>{if(!busy)close();});
  q("movie-link-cancel").addEventListener("click",()=>{if(!busy)close();});
  q("movie-link-dialog").addEventListener("cancel",e=>{
    if(busy){e.preventDefault();return;}
    dialogOpen=false;invalidate();
  });
  q("movie-link-dialog").addEventListener("close",()=>{
    // A close event can arrive after the dialog has already been reopened.
    if(dialogOpen&&!q("movie-link-dialog").open){dialogOpen=false;invalidate();}
  });
  q("movie-link-choose").addEventListener("click",async()=>{
    if(!dialogOpen||busy)return;
    const token=invalidate();
    q("movie-link-file").classList.remove("px-warn");
    q("movie-link-file").textContent="Choose a local movie.";
    if(typeof window.showOpenFilePicker==="function"){
      try{
        const [handle]=await window.showOpenFilePicker({id:"eigetsu-local-movie",multiple:false,
          types:[{description:"Local movies",accept:{"video/webm":[".webm",".bin"],"video/mp4":[".mp4"]}}]});
        if(handle&&token===attempt&&dialogOpen)await accept(await handle.getFile(),handle,token);
        return;
      }catch(error){if(["AbortError","NotAllowedError"].includes(error.name)||token!==attempt||!dialogOpen)return;}
    }
    if(token!==attempt||!dialogOpen)return;
    inputAttempt=token;
    q("movie-link-input").value="";q("movie-link-input").click();
  });
  q("movie-link-input").addEventListener("change",e=>{
    const file=e.target.files[0];e.target.value="";
    const token=inputAttempt;inputAttempt=null;
    if(file&&token!==null)return accept(file,null,token);
  });
  q("movie-link-input").addEventListener("cancel",()=>{inputAttempt=null;});
  q("movie-link-form").addEventListener("submit",async e=>{
    e.preventDefault();
    if(!draft||busy||!dialogOpen)return;
    const label=q("movie-link-name").value.trim();
    if(!label){q("movie-link-name").focus();return;}
    const {identity,handle}=draft;
    let next=makeMovieLink(entry.id,label,identity,handle);
    busy=true;q("movie-link-save").disabled=true;notify();
    try{
      if(handle){
        let valid=false;
        try{valid=sameMovieIdentity(next,await movieIdentity(await handle.getFile()));}catch{}
        if(!valid){
          draft=null;q("movie-link-file").textContent="The selected file changed or is unavailable. Choose it again.";
          return;
        }
      }
      try{
        await store.saveMovieLink(entry.id,next);
        persistent=true;message="Local movie linked. Its catalog identity remains unverified.";
      }catch(error){
        if(handle&&error.name==="DataCloneError"){
          next={...next,handle:null};
          try{
            await store.saveMovieLink(entry.id,next);
            persistent=true;message="Bookmark saved. Choose the same file again when opening.";
          }catch{await pageOnly();}
        }else await pageOnly();
      }
      async function pageOnly(){
        persistent=false;
        try{await store.clearMovieLink(entry.id);message="Browser storage is unavailable. Link kept for this page only.";}
        catch{message="Link kept for this page only. An older saved link may remain in browser storage.";}
      }
      link=next;discardMovie();close();
    }finally{busy=false;q("movie-link-save").disabled=!draft;notify();}
  });
  async function verifyCurrent(current){
    if(link!==current)return false;
    if(!persistent)return true;
    // IndexedDB returns a new handle object on each read. Compare the entry as
    // well as its metadata so a relink to an identical file in another folder
    // cannot silently reuse the old handle.
    const value=await store.loadMovieLink(entry.id);
    const latest=readMovieLink(value);
    let same=latest?.catalogId===entry.id&&latest.label===current.label&&sameMovieIdentity(latest,current);
    if(same){
      if(!!latest.handle!==!!current.handle)same=false;
      else if(current.handle&&latest.handle!==current.handle){
        try{same=typeof current.handle.isSameEntry==="function"&&await current.handle.isSameEntry(latest.handle);}
        catch{same=false;}
      }
    }
    if(link!==current)return false;
    if(same)return true;
    link=latest?.catalogId===entry.id?latest:null;persistent=!!link;
    discardMovie();message="The saved bookmark changed in another tab. Review it before opening.";
    return false;
  }
  async function play(current,file,handle=null){
    if(!await verifyCurrent(current))return;
    if(handle&&!await checkMovieHandle(current,handle))
      throw new Error("The selected file is in a different folder. Relink to use it.");
    if(file.name!==current.name||file.size!==current.size||file.lastModified!==current.lastModified)
      throw new Error("The selected file differs from the bookmark or has changed. Relink to use it.");
    const identity=await movieIdentity(file);
    if(!await verifyCurrent(current))return;
    if(!sameMovieIdentity(current,identity))
      throw new Error("The selected file differs from the bookmark or has changed. Relink to use it.");
    openMovie(current,file,identity.movie);
    message="Opened the user-selected local movie. Catalog identity remains unverified.";
  }
  function failure(error){
    message=error.name==="NotFoundError"?"The linked file is missing or its folder changed. Relink the movie.":
      error.name==="NotAllowedError"||error.name==="SecurityError"?"File access was revoked. Relink the movie.":
      error.message||"Could not open the linked movie. Relink it.";
  }
  async function open(){
    if(!link||busy||loading)return;
    const current=link;
    // A standard file input needs a fresh user selection on every open.
    if(!current.handle){
      reopenRequest=current;
      q("movie-link-reopen-input").value="";q("movie-link-reopen-input").click();return;
    }
    busy=true;notify();
    try{
      if(!await verifyCurrent(current))return;
      let permission=await folderPermission(current.handle);
      if(permission==="prompt")permission=await folderPermission(current.handle,true);
      if(permission!=="granted")throw new Error("File access was not granted or was revoked. Relink the movie.");
      await play(current,await current.handle.getFile());
    }catch(error){failure(error);}
    finally{busy=false;notify();}
  }
  q("movie-link-reopen-input").addEventListener("change",async e=>{
    const file=e.target.files[0];e.target.value="";
    const current=reopenRequest;reopenRequest=null;
    if(!file||!current||link!==current||busy)return;
    busy=true;notify();
    try{await play(current,file);}catch(error){failure(error);}
    finally{busy=false;notify();}
  });
  q("movie-link-reopen-input").addEventListener("cancel",()=>{reopenRequest=null;});
  async function clear(){
    if(busy||loading)return;
    busy=true;notify();
    try{
      if(persistent)await store.clearMovieLink(entry.id);
      link=null;persistent=false;discardMovie();message="Local movie link cleared.";
    }catch{message="Could not clear the saved link. Retry or clear this site's browser data.";}
    finally{busy=false;notify();}
  }
  return {ready,state,dialog,open,clear};
}
