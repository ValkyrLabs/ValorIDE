import { randomBytes } from "crypto";

export const hostedBlueprintUrl = "https://valkyrlabs.com/openapi-designer/valoride";
export function hostedBlueprintHtml(bound: boolean) {
  const nonce = randomBytes(16).toString("hex");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src https://valkyrlabs.com; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Blueprint</title>
<style nonce="${nonce}">
html,body{height:100%;margin:0}body{display:flex;flex-direction:column;color:var(--vscode-foreground);background:var(--vscode-editor-background);font:var(--vscode-font-size) var(--vscode-font-family)}
nav{display:flex;gap:.4rem;flex-wrap:wrap;padding:.55rem}button{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);border:1px solid var(--vscode-button-border,transparent);border-radius:3px;padding:.35rem .65rem;cursor:pointer;font:inherit}button:focus-visible{outline:1px solid var(--vscode-focusBorder)}button:disabled{opacity:.55;cursor:default}#impact{padding:.5rem .7rem;max-height:42vh;overflow:auto;border-bottom:1px solid var(--vscode-panel-border)}#impact h2{font-size:1.05rem;margin:.25rem 0}#impact li{margin:.4rem 0;overflow-wrap:anywhere}#impact p{margin:.3rem 0}#impact ul{padding-left:1.3rem}#generate{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}p{margin:0 .6rem .5rem;color:var(--vscode-descriptionForeground)}iframe{border:0;flex:1;width:100%;min-height:0}
</style></head><body>
<nav aria-label="Blueprint actions"><button id="import" disabled>Upload local file</button><button id="export" disabled>Download file</button>${bound ? '<button id="review" disabled>Review contract impact</button><button id="save" aria-describedby="status" disabled>Save Blueprint</button><button id="generate" aria-describedby="status" disabled>Save &amp; regenerate</button>' : ''}
<button id="retry" hidden>Reload editor</button></nav>
<p role="status" aria-live="polite" id="status">Opening the ValkyrLabs Blueprint editor…</p>
<section id="impact" aria-label="Contract impact review" hidden></section>
<iframe id="editor" title="ValkyrLabs Blueprint designer" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"></iframe>
<script nonce="${nonce}">(() => {
const api=acquireVsCodeApi(), status=document.getElementById("status"), retry=document.getElementById("retry");
let frame=document.getElementById("editor");
const channel="valkyr.blueprint.v1", origin="https://valkyrlabs.com";
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,"0")).join("");
const buttons=["import","export","save","generate","review"].map(id=>document.getElementById(id)).filter(Boolean);
const save=document.getElementById("save"), generate=document.getElementById("generate");
let port, pending, loadId, timer, connected=false, ready=false, busy=false, publishable=false, conflict=false, reviewed=false, retryBaseline=false, text="", availability="";
const sync=()=>{
 buttons.forEach(button=>{
  const canReview=conflict && (button===save || button===generate);
  button.disabled=!ready||busy||(!publishable && !canReview && button.id!=="import" && button.id!=="export");
 });
 if(save)save.textContent=conflict&&!reviewed?"Review & save…":"Save Blueprint";
 if(generate)generate.textContent=conflict&&!reviewed?"Review & regenerate…":"Save & regenerate";
 const label=text+(!busy && availability ? " "+availability : "");
 if(status.textContent!==label)status.textContent=label;
};
const send=message=>api.postMessage({...message,loadId});
const ended=message=>{pending=undefined;busy=false;text=message;sync();};
const fail=message=>{clearTimeout(timer);if(!retryBaseline){retry.textContent="Reload editor";retry.hidden=false;}ended(message);};
const start=()=>{clearTimeout(timer);if(port)port.close();port=undefined;connected=false;ready=false;publishable=false;conflict=false;reviewed=false;availability="";
loadId=newId();retryBaseline=false;retry.hidden=true;document.getElementById("impact").hidden=true;ended("Opening the ValkyrLabs Blueprint editor…");
if(frame.hasAttribute("src")){
 const next=frame.cloneNode(false);next.removeAttribute("src");frame.replaceWith(next);frame=next;
}
frame.src="${hostedBlueprintUrl}";
timer=setTimeout(()=>fail("Blueprint did not connect. Check your connection and that the matching ValkyrLabs web editor is available."),20000);};
window.addEventListener("message",event=>{
 const m=event.data;if(!m || typeof m!=="object")return;
 if(event.source===frame.contentWindow){
  if(event.origin!==origin || m.channel!==channel || m.type!=="ready" || port)return;
  const pair=new MessageChannel(), attempt=loadId;port=pair.port1;
  port.onmessage=({data})=>{
   if(attempt!==loadId)return;
   if(data?.type==="connected"){
    if(connected)return;
    connected=true;clearTimeout(timer);
    text="Loading Blueprint from ValorIDE…";sync();
    timer=setTimeout(()=>fail("ValorIDE did not return a Blueprint. Reload the editor to try again."),20000);
    send({type:"blueprintLoad"});return;
   }
   if(!pending || data?.id!==pending.id)return;
   const op=pending.action;pending=undefined;clearTimeout(timer);
   if(data.type!=="snapshot")return ended(typeof data.error==="string"?data.error:"The Blueprint could not be read.");
   send({type:op==="review"?"blueprintReview":op==="export"?"blueprintExport":"blueprintSave",specification:data.specification,regenerate:op==="generate"});
  };
  frame.contentWindow.postMessage({type:"connect",channel},origin,[pair.port2]);return;
 }
 // VS Code posts from a same-origin wrapper and masks window.parent. Require its
 // origin and the current load ID, which is never sent to the hosted iframe.
 if(event.origin!==window.origin || event.origin==="null" || m.loadId!==loadId || !connected)return;
 if(m.type==="blueprintImpact"){
  const box=document.getElementById("impact");box.replaceChildren();box.hidden=false;
  const line=(parent,tag,text)=>{const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;};
  const heading=line(box,"h2","Contract impact");heading.tabIndex=-1;
  line(box,"p","Saved revision "+m.baseline.slice(0,12)+" → reviewed draft "+m.draftHash.slice(0,12)+".");
  line(box,"p",m.total+" operation definitions changed."+ (m.truncated?" Showing the first "+m.rows.length+".":""));
  line(box,"p",!m.lookupAvailable?"Workflow bindings are unavailable; consumer coverage is unknown.":m.partial?"Only part of the registered binding inventory was inspected. Other consumers may exist.":"Coverage includes readable saved workflows and versions with recorded source revisions. Older versions may lack source evidence.");
  if(m.unresolved)line(box,"p","Unresolved references, referenced path items, or ambiguous operation IDs limit coverage.");
  const list=document.createElement("ul");box.append(list);
  for(const row of m.rows){
   const item=line(list,"li",row.kind+" · "+row.route+" · "+[row.before,row.after].filter((x,i,a)=>x && a.indexOf(x)===i).join(" → "));
   if(!row.consumers.length){line(item,"small"," — No verified consumer link in the inspected scope.");}
   for(const c of row.consumers){
    const inspect=(label,versionOnly)=>{const b=line(item,"button",label);b.type="button";b.onclick=()=>send({type:"blueprintInspectConsumer",reviewId:m.reviewId,index:c.index,versionOnly});};
    if(c.workflowVersionId)inspect("Review version and fixtures "+c.workflowVersionId,true);
    if(c.executionId)inspect("Review recorded fixture run "+c.executionId,false);
    else if(!c.workflowVersionId)inspect("Open workflow "+c.workflowId,false);
   }
  }
  const close=line(box,"button","Close impact review");close.onclick=()=>{box.hidden=true;document.getElementById("review").focus();};
  ended("Impact review ready.");heading.focus();
 }
 else if(m.type==="blueprintLoaded" && !ready){
  clearTimeout(timer);port.postMessage({type:"document",specification:m.document.specification});
  ready=true;retry.hidden=true;publishable=m.publishable===true;availability=m.availability||"";
  ended(m.localFilename?"Editing local Blueprint: "+m.localFilename+".":${JSON.stringify(bound ? "Editing this application’s Blueprint." : "Local draft — open Blueprint from an app to save or regenerate it.")});
 }
 else if(m.type==="blueprintAvailability" && ready){
  publishable=m.publishable===true;conflict=m.conflict===true;reviewed=conflict && m.reviewed===true;availability=m.availability||"";
  retryBaseline=m.retry===true;retry.hidden=!retryBaseline;retry.textContent="Retry revision check";sync();
 }
 else if(m.type==="blueprintImported" && ready){port.postMessage({type:"document",specification:m.document.specification});ended("Local file loaded as a draft; it has not been published.");}
 else if(m.type==="blueprintSaved"){text=m.regenerating?"Blueprint saved. Regenerating the saved revision…":"Blueprint saved.";if(m.regenerating)sync();else ended(text);}
 else if(m.type==="blueprintProgress"){text=m.status;sync();}
 else if(m.type==="blueprintGenerated"){ended("Regenerated project: "+m.artifact.extractedPath);}
 else if(m.type==="blueprintNotice"){ended(m.text);}
 else if(m.type==="blueprintError"){fail(m.error);}
});
for(const b of buttons)b.addEventListener("click",()=>{
 if(b.disabled)return;document.getElementById("impact").hidden=true;busy=true;
 text=conflict && (b===save || b===generate) && !reviewed?"Preparing Blueprint comparison…":"Preparing Blueprint…";sync();
 if(b.id==="import"){send({type:"blueprintImport"});return;}
 pending={id:newId(),action:b.id};port.postMessage({type:"read",id:pending.id});
 timer=setTimeout(()=>fail("The editor did not return a draft. Your changes have not been published."),10000);
});
retry.onclick=()=>{if(busy)return;if(retryBaseline){retry.hidden=true;send({type:"blueprintRetryBaseline"});}else if(!ready||confirm("Reload the Blueprint and discard unsaved editor changes?"))start();};start();
})();</script></body></html>`;
}
