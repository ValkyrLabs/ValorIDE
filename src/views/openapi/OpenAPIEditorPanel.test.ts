import * as vscode from "vscode";
import { JSDOM } from "jsdom";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OpenAPIEditorPanel } from "./OpenAPIEditorPanel";
import { hostedBlueprintUrl } from "./hostedBlueprintHtml";
import { getSecret } from "@core/storage/state";
import { getValkyraiBasePath } from "@utils/serverValkyraiHost";
import { getValkyrLabsRtkApiClient, ValkyrLabsApiError } from "@services/valkyrai/ValkyrLabsRtkApi";
import { downloadApplicationArtifact } from "@services/applicationArtifactDownload";
import { openWorkflowStudioTarget as navigate } from "../../integrations/workflows/workflowStudioNavigation";
import { BLUEPRINT_MARKER, specificationHash } from "../../services/projectBlueprintSync";

jest.mock("../../integrations/workflows/workflowStudioNavigation",()=>({openWorkflowStudioTarget:jest.fn()}));
jest.mock("vscode",()=>({
  workspace:{isTrusted:true,workspaceFolders:[{uri:{fsPath:"/workspace",scheme:"file"}}],fs:{writeFile:jest.fn(),readFile:jest.fn(),stat:jest.fn()},registerTextDocumentContentProvider:jest.fn()},
  window:{createWebviewPanel:jest.fn(),showOpenDialog:jest.fn(),showSaveDialog:jest.fn(),showWarningMessage:jest.fn(),showErrorMessage:jest.fn(),showWorkspaceFolderPick:jest.fn()},
  commands:{executeCommand:jest.fn()},
  ViewColumn:{Active:-1}, Uri:{joinPath:(_u:any,p:string)=>p,file:(fsPath:string)=>({scheme:"file",fsPath}),parse:(value:string)=>({toString:()=>value})}
}));
jest.mock("@core/storage/state",()=>({getSecret:jest.fn()}));
jest.mock("@utils/serverValkyraiHost",()=>({getValkyraiBasePath:jest.fn()}));
jest.mock("@utils/thorapi",()=>({resolveThorapiFolderPath:(p:string)=>p+"/thorapi"}));
jest.mock("@services/applicationArtifactDownload",()=>({downloadApplicationArtifact:jest.fn()}));
jest.mock("@services/valkyrai/ValkyrLabsRtkApi",()=>({getValkyrLabsRtkApiClient:jest.fn(),ValkyrLabsApiError:class extends Error{constructor(message:string,readonly status:number){super(message);}}}));
const id="11111111-1111-4111-8111-111111111111", rev="22222222-2222-4222-8222-222222222222", next="33333333-3333-4333-8333-333333333333";
const backend="https://api-0.valkyrlabs.com/v1";
const spec={openapi:"3.0.3",info:{title:"Demo",version:"1"},paths:{}};
const edit={...spec,info:{...spec.info,title:"Edited"}};
const doc={applicationId:id,specId:rev,etag:"a".repeat(64),filename:"api.yaml",specification:spec};
const native={extensionUri:{}} as vscode.ExtensionContext;
const loadId="a".repeat(32), retryId="b".repeat(32);
let panel:any, close:()=>void, receive:(m:any)=>Promise<void>, post:jest.Mock, transport:jest.Mock;
function open(applicationId:string|undefined=id){OpenAPIEditorPanel.open(native,{applicationId,applicationName:"Demo",preferWorkspaceBlueprint:true});}
beforeEach(()=>{
  jest.resetAllMocks();
  (vscode.workspace as any).workspaceFolders=[{uri:{fsPath:"/workspace",scheme:"file"}}];
  (getValkyraiBasePath as jest.Mock).mockReturnValue(backend);
  (getSecret as jest.Mock).mockResolvedValue("test-session");
  (vscode.window.showWarningMessage as jest.Mock).mockResolvedValue("Save and regenerate");
  (vscode.workspace.registerTextDocumentContentProvider as jest.Mock).mockReturnValue({dispose:jest.fn()});
  post=jest.fn(async()=>true);
  panel={webview:{postMessage:post,onDidReceiveMessage:(h:typeof receive)=>{receive=m=>h({loadId,...m});}},onDidDispose:(h:()=>void)=>{close=h;},dispose:()=>close(),reveal:jest.fn()};
  (vscode.window.createWebviewPanel as jest.Mock).mockReturnValue(panel);
  transport=jest.fn(async({method})=>({data:method==="PUT"?{...doc,specification:edit,specId:next,etag:"b".repeat(64)}:doc}));
  (getValkyrLabsRtkApiClient as jest.Mock).mockReturnValue({request:transport});
  (downloadApplicationArtifact as jest.Mock).mockResolvedValue({extractedPath:"/workspace/Demo-v1"});
});
afterEach(()=>panel.dispose());
it("loads the hosted editor and reveals no credential or document in iframe URL/HTML",async()=>{
  open();expect(panel.webview.html).toContain(hostedBlueprintUrl);
  expect(panel.webview.html).not.toMatch(/test-session|localhost|__valorideBlueprint|unsafe-eval/);
  await receive({type:"blueprintLoad"});expect(transport.mock.calls[0][0]).toMatchObject({url:`${backend}/thorapi/applications/${id}/openapi`,redirect:"error"});
  expect(post).toHaveBeenCalledWith({type:"blueprintLoaded",loadId,document:{specification:spec},publishable:true});
});
it("pins save and subsequent generation to the selected app, native ETag, and newly saved revision",async()=>{
  open();await receive({type:"blueprintLoad"});
  await receive({type:"blueprintSave",applicationId:next,expectedEtag:"spoof",filename:"evil",specification:edit,regenerate:true});
  expect(transport.mock.calls[1][0]).toMatchObject({url:`${backend}/thorapi/applications/${id}/openapi`,method:"PUT",json:{expectedEtag:doc.etag,filename:"api.yaml",specification:edit}});
  expect(downloadApplicationArtifact).toHaveBeenCalledWith(expect.objectContaining({applicationId:id,expectedSpecId:next,jwtToken:"test-session"}));
});
it("does not overwrite or regenerate after session rollover, cancellation, or failed save",async()=>{
  open();await receive({type:"blueprintLoad"});
  (vscode.window.showWarningMessage as jest.Mock).mockResolvedValueOnce(undefined);
  await receive({type:"blueprintSave",specification:edit,regenerate:true});expect(transport).toHaveBeenCalledTimes(1);
  transport.mockRejectedValueOnce(new Error("Conflict"));await receive({type:"blueprintSave",specification:edit,regenerate:true});
  (getSecret as jest.Mock).mockResolvedValue("someone-else");await receive({type:"blueprintSave",specification:edit,regenerate:true});
  expect(transport).toHaveBeenCalledTimes(2);expect(downloadApplicationArtifact).not.toHaveBeenCalled();
});
it("asks for a download workspace when an Apps editor has no selected project in a multi-root window",async()=>{
  open(); await receive({type:"blueprintLoad"});
  const extra={uri:{scheme:"file",fsPath:"/other"}};
  (vscode.workspace as any).workspaceFolders.push(extra);
  await receive({type:"blueprintSave",regenerate:true,specification:edit});
  expect(transport).toHaveBeenCalledTimes(1); expect(downloadApplicationArtifact).not.toHaveBeenCalled();
  (vscode.window.showWorkspaceFolderPick as jest.Mock).mockResolvedValue(extra);
  await receive({type:"blueprintSave",regenerate:true,specification:edit});
  expect(downloadApplicationArtifact).toHaveBeenCalledWith(expect.objectContaining({selectedWorkspace:extra.uri}));
});
it("loads local YAML as an unpublished draft and exports current edits only to the user's chosen path",async()=>{
  OpenAPIEditorPanel.open(native);await receive({type:"blueprintLoad"});
  (vscode.window.showOpenDialog as jest.Mock).mockResolvedValue([{scheme:"file",fsPath:"/examples/test.yaml"}]);
  (vscode.workspace.fs.stat as jest.Mock).mockResolvedValue({size:80});
  (vscode.workspace.fs.readFile as jest.Mock).mockResolvedValue(Buffer.from("openapi: 3.0.3\ninfo: {title: Demo, version: '1'}\npaths: {}\n"));
  await receive({type:"blueprintImport"});expect(post).toHaveBeenCalledWith({type:"blueprintImported",loadId,document:{specification:spec}});
  const target={scheme:"file",fsPath:"/chosen/api.json"};(vscode.window.showSaveDialog as jest.Mock).mockResolvedValue(target);
  await receive({type:"blueprintExport",path:"/untrusted/secret.txt",specification:edit});
  expect(vscode.workspace.fs.writeFile).toHaveBeenCalledWith(target,Buffer.from(JSON.stringify(edit,null,2)+"\n"));
  expect(transport).not.toHaveBeenCalled();expect(getSecret).not.toHaveBeenCalled();expect(downloadApplicationArtifact).not.toHaveBeenCalled();
});
it("rejects a wrong-app canonical response and a changed backend before showing a document",async()=>{
  open();transport.mockResolvedValueOnce({data:{...doc,applicationId:next}});await receive({type:"blueprintLoad"});
  (getValkyraiBasePath as jest.Mock).mockReturnValue("https://other.example/v1");await receive({type:"blueprintLoad"});
  expect(transport).toHaveBeenCalledTimes(1);expect(post).not.toHaveBeenCalledWith(expect.objectContaining({type:"blueprintLoaded"}));
});
it("accepts a same-origin VS Code wrapper reply for the current load, but not a spoofed iframe or stale load",()=>{
  open();const send=jest.fn(), connect=jest.fn(), response={onmessage:null as any,postMessage:jest.fn(),close:jest.fn()};
  const dom=new JSDOM(panel.webview.html,{url:"https://test.vscode-webview.net",runScripts:"dangerously",beforeParse(w){
    (w as any).acquireVsCodeApi=()=>({postMessage:send});
    (w as any).MessageChannel=class{port1=response;port2={}};
  }});
  try {
    const w=dom.window, frame=(w.document.querySelector("iframe") as any).contentWindow;
    frame.postMessage=connect;
    const ready=(origin:string)=>w.dispatchEvent(new w.MessageEvent("message",{source:frame,origin,data:{channel:"valkyr.blueprint.v1",type:"ready"}}));
    ready("https://evil.example");expect(connect).not.toHaveBeenCalled();
    ready("https://valkyrlabs.com");expect(connect).toHaveBeenCalledWith(expect.objectContaining({type:"connect"}),"https://valkyrlabs.com",[{}]);
    response.onmessage({data:{type:"connected"}});
    response.onmessage({data:{type:"connected"}});
    expect(send).toHaveBeenCalledWith({type:"blueprintLoad",loadId:expect.any(String)});
    const reply={type:"blueprintLoaded",loadId:send.mock.calls[0][0].loadId,document:{specification:edit}};
    const wrapper=new JSDOM("",{url:w.origin});
    const deliver=(data:unknown,origin=w.origin,source:any=wrapper.window)=>
      w.dispatchEvent(new w.MessageEvent("message",{source,origin,data}));
    try {
      deliver(reply,"https://valkyrlabs.com",frame);
      deliver(reply,"https://evil.example");
      deliver({...reply,loadId});
      expect(response.postMessage).not.toHaveBeenCalled();
      deliver(reply);
      expect(response.postMessage).toHaveBeenCalledWith({type:"document",specification:edit});
    } finally { wrapper.window.close(); }
    response.onmessage({data:{type:"snapshot",id:"unrequested",specification:edit}});
    w.dispatchEvent(new w.MessageEvent("message",{source:frame,origin:"https://valkyrlabs.com",data:{type:"blueprintSave",specification:edit}}));
    expect(send).toHaveBeenCalledTimes(1);
  }finally{dom.window.close();}
});

it("offers a retry if the hosted iframe connects but ValorIDE never sends a document",()=>{
  open();
  const send=jest.fn(), response={onmessage:null as any,postMessage:jest.fn(),close:jest.fn()};
  const dom=new JSDOM(panel.webview.html,{url:"https://test.vscode-webview.net",runScripts:"dangerously",beforeParse(w){
    (w as any).acquireVsCodeApi=()=>({postMessage:send});
    (w as any).MessageChannel=class{port1=response;port2={}};
    w.setTimeout=jest.fn().mockReturnValue(1);
  }});
  try {
    const w=dom.window, frame=w.document.querySelector("iframe")!, retry=w.document.querySelector<HTMLButtonElement>("#retry")!;
    const connect=(source:any)=>w.dispatchEvent(new w.MessageEvent("message",{source,origin:"https://valkyrlabs.com",data:{channel:"valkyr.blueprint.v1",type:"ready"}}));
    connect((frame as any).contentWindow);
    response.onmessage({data:{type:"connected"}});
    expect(w.document.querySelector("#status")?.textContent).toMatch(/Loading Blueprint/);
    (w.setTimeout as jest.Mock).mock.calls.at(-1)![0]();
    expect(retry.hidden).toBe(false);
    expect(w.document.querySelector("#status")?.textContent).toMatch(/did not return a Blueprint/);
    retry.click();
    expect(response.close).toHaveBeenCalled();
    expect(retry.hidden).toBe(true);
    const reloaded=w.document.querySelector("iframe")!;
    expect(reloaded).not.toBe(frame);
    connect((reloaded as any).contentWindow);
    response.onmessage({data:{type:"connected"}});
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].loadId).not.toBe(send.mock.calls[0][0].loadId);
  } finally { dom.window.close(); }
});

it("exposes review and regenerate for a revision conflict instead of stranding the draft",()=>{
  open();
  const send=jest.fn(), response={onmessage:null as any,postMessage:jest.fn(),close:jest.fn()};
  const dom=new JSDOM(panel.webview.html,{url:"https://test.vscode-webview.net",runScripts:"dangerously",beforeParse(w){
    (w as any).acquireVsCodeApi=()=>({postMessage:send});
    (w as any).MessageChannel=class{port1=response;port2={}};
  }});
  try {
    const w=dom.window, frame=w.document.querySelector("iframe")!.contentWindow!;
    const generate=w.document.querySelector<HTMLButtonElement>("#generate")!;
    frame.postMessage=jest.fn();
    w.dispatchEvent(new w.MessageEvent("message",{source:frame,origin:"https://valkyrlabs.com",data:{channel:"valkyr.blueprint.v1",type:"ready"}}));
    response.onmessage({data:{type:"connected"}});
    const deliver=(data:unknown)=>w.dispatchEvent(new w.MessageEvent("message",{origin:w.origin,data:{...data as object,loadId:send.mock.calls[0][0].loadId}}));
    deliver({type:"blueprintLoaded",document:{specification:spec},publishable:false});
    deliver({type:"blueprintAvailability",publishable:false,retry:true,availability:"Unavailable"});
    expect(generate.disabled).toBe(true);
    deliver({type:"blueprintAvailability",publishable:false,conflict:true,availability:"Compare revisions first"});
    expect(generate.disabled).toBe(false);
    expect(generate.textContent).toBe("Review & regenerate…");
    generate.click();
    const read=response.postMessage.mock.calls.at(-1)![0];
    expect(read).toMatchObject({type:"read"});
    response.onmessage({data:{type:"snapshot",id:read.id,specification:edit}});
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintSave",specification:edit,regenerate:true}));
    deliver({type:"blueprintAvailability",publishable:false,conflict:true,reviewed:true});
    deliver({type:"blueprintNotice",text:"Comparison opened"});
    expect(generate.textContent).toBe("Save & regenerate");
    expect(generate.disabled).toBe(false);
    expect(response.postMessage.mock.calls.filter(([m])=>m.type==="document")).toHaveLength(1);
  } finally {dom.window.close();}
});

describe("opening a bound local Blueprint",()=>{
  const file="clipping-service.openapi.json";
  let root:string;
  const bind=async(overrides:Record<string,unknown>={})=>
    fs.writeFile(path.join(root,BLUEPRINT_MARKER),JSON.stringify({schemaVersion:1,applicationId:id,backend,specificationPath:file,
      baselineHash:specificationHash(spec),...overrides}));
  beforeEach(async()=>{
    root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"valoride-blueprint-panel-")));
    (vscode.workspace as any).workspaceFolders=[{uri:vscode.Uri.file(root)}];
    await bind();
    await fs.writeFile(path.join(root,file),JSON.stringify(edit));
  });
  afterEach(async()=>fs.rm(root,{recursive:true,force:true}));

  it("loads the bound file from Apps before the server responds and never replaces the draft on readiness",async()=>{
    let reply!:(data:{data:typeof doc})=>void, requested!:()=>void;
    const issued=new Promise<void>(resolve=>{requested=resolve;});
    transport.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;requested();}));
    open();
    const loading=receive({type:"blueprintLoad"});
    await issued;
    expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"blueprintLoaded",document:{specification:edit},localFilename:file,publishable:false}));
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({timeoutMs:12_000}));
    await receive({type:"blueprintSave",specification:edit});
    expect(transport).toHaveBeenCalledTimes(1);
    const target=vscode.Uri.file(path.join(root,"draft.json"));
    (vscode.window.showSaveDialog as jest.Mock).mockResolvedValue(target);
    await receive({type:"blueprintExport",specification:edit});
    expect(vscode.workspace.fs.writeFile).toHaveBeenCalledWith(target,expect.any(Buffer));
    reply({data:doc});
    await loading;
    expect(post.mock.calls.filter(([m])=>m.type==="blueprintLoaded")).toHaveLength(1);
    expect(post).toHaveBeenLastCalledWith({type:"blueprintAvailability",loadId,publishable:true});
    await receive({type:"blueprintSave",specification:edit});
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({method:"PUT",json:{filename:file,expectedEtag:doc.etag,specification:edit}}));
    expect(await fs.readFile(path.join(root,file),"utf8")).toBe(JSON.stringify(edit));
  });

  it("keeps the draft usable if the canonical revision check fails and retries without reloading the draft",async()=>{
    transport.mockRejectedValueOnce(new Error("Database unavailable"));
    open();
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"blueprintLoaded",document:{specification:edit}}));
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintAvailability",publishable:false,retry:true}));
    await receive({type:"blueprintRetryBaseline"});
    expect(post).toHaveBeenLastCalledWith({type:"blueprintAvailability",loadId,publishable:true});
    expect(post.mock.calls.filter(([m])=>m.type==="blueprintLoaded")).toHaveLength(1);
  });

  it("accepts server ETag churn when the saved content still matches the checkout's base",async()=>{
    await bind({etag:"e".repeat(64),specId:rev});
    open();
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenLastCalledWith({type:"blueprintAvailability",loadId,publishable:true});
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({method:"PUT",json:expect.objectContaining({expectedEtag:doc.etag})}));
    expect(downloadApplicationArtifact).toHaveBeenCalledWith(expect.objectContaining({expectedSpecId:next}));
  });

  const savedElsewhere={...doc,etag:"c".repeat(64),specification:{...spec,paths:{"/published":{}}}};

  it("opens a read-only diff for a real conflict and regenerates only the explicitly reviewed draft",async()=>{
    transport.mockResolvedValueOnce({data:savedElsewhere}).mockResolvedValueOnce({data:savedElsewhere});
    open(); await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintAvailability",publishable:false,conflict:true}));
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    expect(transport.mock.calls.map(([r])=>r.method)).toEqual([undefined,undefined]);
    expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
    expect(downloadApplicationArtifact).not.toHaveBeenCalled();
    const provider=(vscode.workspace.registerTextDocumentContentProvider as jest.Mock).mock.calls[0][1];
    const [cmd,before,after]=(vscode.commands.executeCommand as jest.Mock).mock.calls[0];
    expect(cmd).toBe("vscode.diff");
    expect(provider.provideTextDocumentContent(before)).toContain("/published:");
    expect(provider.provideTextDocumentContent(after)).toContain("title: Edited");
    expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"blueprintAvailability",publishable:false,conflict:true,reviewed:true}));

    (vscode.window.showWarningMessage as jest.Mock).mockResolvedValueOnce(undefined);
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    expect(transport).toHaveBeenCalledTimes(2);
    expect(downloadApplicationArtifact).not.toHaveBeenCalled();
    await receive({type:"blueprintSave",specification:edit,regenerate:true,expectedEtag:"injected"});
    expect(vscode.window.showWarningMessage).toHaveBeenLastCalledWith(expect.any(String),{
      modal:true,detail:expect.stringContaining("replaces the saved Blueprint with the reviewed draft"),
    },"Save and regenerate");
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({method:"PUT",json:{filename:file,expectedEtag:savedElsewhere.etag,specification:edit}}));
    expect(downloadApplicationArtifact).toHaveBeenCalledWith(expect.objectContaining({expectedSpecId:next}));
    expect(post).toHaveBeenCalledWith({type:"blueprintAvailability",loadId,publishable:true});
    expect(post.mock.calls.filter(([m])=>["blueprintLoaded","blueprintImported"].includes(m.type))).toHaveLength(1);
    expect(await fs.readFile(path.join(root,file),"utf8")).toBe(JSON.stringify(edit));
  });

  it("requires a fresh comparison for edited drafts and does not retry a stale write or generate",async()=>{
    transport.mockResolvedValueOnce({data:savedElsewhere}).mockResolvedValueOnce({data:savedElsewhere}).mockResolvedValueOnce({data:savedElsewhere});
    open(); await receive({type:"blueprintLoad"});
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    const reconciled={...edit,paths:savedElsewhere.specification.paths};
    await receive({type:"blueprintSave",specification:reconciled,regenerate:true});
    expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(2);
    expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
    transport.mockRejectedValueOnce(new ValkyrLabsApiError("Revision moved",409));
    await receive({type:"blueprintSave",specification:reconciled,regenerate:true});
    expect(transport.mock.calls.filter(([r])=>r.method==="PUT")).toHaveLength(1);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"blueprintAvailability",publishable:false,conflict:true,availability:expect.stringContaining("changed again")}));
    expect(downloadApplicationArtifact).not.toHaveBeenCalled();
    transport.mockResolvedValueOnce({data:{...savedElsewhere,etag:"d".repeat(64)}});
    await receive({type:"blueprintSave",specification:reconciled,regenerate:true});
    expect(vscode.commands.executeCommand).toHaveBeenCalledTimes(3);
    expect(transport.mock.calls.filter(([r])=>r.method==="PUT")).toHaveLength(1);
  });

  it("requires explicit confirmation before replacing a saved revision without regenerating",async()=>{
    transport.mockResolvedValueOnce({data:savedElsewhere}).mockResolvedValueOnce({data:savedElsewhere});
    open(); await receive({type:"blueprintLoad"});
    await receive({type:"blueprintSave",specification:edit});
    await receive({type:"blueprintSave",specification:edit});
    expect(transport).toHaveBeenCalledTimes(2);
    (vscode.window.showWarningMessage as jest.Mock).mockResolvedValueOnce("Save reviewed draft");
    await receive({type:"blueprintSave",specification:edit});
    expect(transport).toHaveBeenLastCalledWith(expect.objectContaining({method:"PUT",json:expect.objectContaining({expectedEtag:savedElsewhere.etag})}));
    expect(downloadApplicationArtifact).not.toHaveBeenCalled();
  });

  it("does not regenerate when the save response does not contain the reviewed draft",async()=>{
    transport.mockResolvedValueOnce({data:savedElsewhere}).mockResolvedValueOnce({data:savedElsewhere});
    open(); await receive({type:"blueprintLoad"});
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    transport.mockResolvedValueOnce({data:{...savedElsewhere,specId:next}});
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    expect(transport).toHaveBeenCalledTimes(3);
    expect(downloadApplicationArtifact).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"blueprintAvailability",conflict:true,availability:expect.stringContaining("different Blueprint")}));
  });

  it("skips an unnecessary write if the latest saved content now matches the draft",async()=>{
    transport.mockResolvedValueOnce({data:savedElsewhere}).mockResolvedValueOnce({data:{...doc,specification:edit,specId:next}});
    open(); await receive({type:"blueprintLoad"});
    await receive({type:"blueprintSave",specification:edit,regenerate:true});
    expect(transport.mock.calls.map(([r])=>r.method)).toEqual([undefined,undefined]);
    expect(vscode.commands.executeCommand).not.toHaveBeenCalled();
    expect(downloadApplicationArtifact).toHaveBeenCalledWith(expect.objectContaining({expectedSpecId:next}));
  });

  it("does not read a local file bound to a different backend",async()=>{
    await bind({backend:"https://other.example/v1"});
    open();
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenLastCalledWith({type:"blueprintLoaded",loadId,document:{specification:spec},publishable:true});
  });

  it("does not disclose the workspace draft on an external Application handoff",async()=>{
    OpenAPIEditorPanel.open(native,{applicationId:id});
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenLastCalledWith({type:"blueprintLoaded",loadId,document:{specification:spec},publishable:true});
  });

  it("loads a unique matching download but does not choose between two local copies",async()=>{
    const output=path.join(root,"thorapi"), marker=await fs.readFile(path.join(root,BLUEPRINT_MARKER));
    await fs.rm(path.join(root,BLUEPRINT_MARKER));
    const addDownload=async(name:string,specification:unknown)=>{
      const checkout=path.join(output,name);
      await fs.mkdir(checkout,{recursive:true});
      await fs.writeFile(path.join(checkout,BLUEPRINT_MARKER),marker);
      await fs.writeFile(path.join(checkout,file),JSON.stringify(specification));
    };
    await addDownload("download-one",edit);
    open();
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"blueprintLoaded",document:{specification:edit},localFilename:file}));
    await addDownload("download-two",spec);
    await receive({type:"blueprintLoad",loadId:retryId});
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintError",error:expect.stringContaining("Multiple local Blueprints")}));
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("keeps canonical-only behavior in an untrusted workspace",async()=>{
    const workspace=vscode.workspace as any;
    workspace.isTrusted=false;
    try {
      open();
      await receive({type:"blueprintLoad"});
      expect(post).toHaveBeenLastCalledWith({type:"blueprintLoaded",loadId,document:{specification:spec},publishable:true});
    } finally { workspace.isTrusted=true; }
  });

  it("keeps a pending sync intact and does not authorize a write",async()=>{
    await bind({etag:doc.etag,specId:rev,pending:{expectedEtag:doc.etag,specificationHash:specificationHash(edit)}});
    open();
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintLoaded",publishable:false,availability:expect.stringContaining("pending")}));
    await receive({type:"blueprintSave",specification:edit});
    expect(transport).not.toHaveBeenCalled();
  });

  it("reports a missing bound file and refuses to follow a symlink",async()=>{
    const project=vscode.Uri.file(root);
    await fs.rm(path.join(root,file));
    OpenAPIEditorPanel.open(native,{applicationId:id,selectedProject:project,selectedWorkspace:project});
    await receive({type:"blueprintLoad"});
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintError",error:expect.stringContaining("is missing")}));
    await fs.symlink(BLUEPRINT_MARKER,path.join(root,file));
    await receive({type:"blueprintLoad",loadId:retryId});
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintError",error:expect.stringContaining("symbolic link")}));
    expect(transport).not.toHaveBeenCalled();
  });
});

it("ignores superseded load responses and operations from the old editor connection",async()=>{
  let reply!:(data:{data:typeof doc})=>void, requested!:()=>void;
  const issued=new Promise<void>(resolve=>{requested=resolve;});
  transport.mockImplementationOnce(()=>new Promise(resolve=>{reply=resolve;requested();}));
  open();
  const loading=receive({type:"blueprintLoad"});
  await issued;
  await receive({type:"blueprintLoad",loadId:retryId});
  reply({data:doc});
  await loading;
  await receive({type:"blueprintSave",specification:edit});
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:"blueprintLoaded",loadId:retryId}));
  expect(transport).toHaveBeenCalledTimes(2);
});
it("reviews only the host-pinned Application and resolves a Studio target from canonical bindings",async()=>{
  const operation = {get:{operationId:"listInvoices",responses:{"200":{description:"ok"}}}};
  const source={...spec,paths:{"/invoices":operation}};
  const draft={...source,paths:{}};
  open(); transport.mockResolvedValueOnce({data:{...doc,specification:source}});
  await receive({type:"blueprintLoad"});
  transport.mockResolvedValueOnce({data:{applicationId:id,specId:rev,etag:doc.etag,truncated:false,bindings:[{operationId:"listInvoices",workflowId:next,workflowVersionId:id,executionId:rev}]}});
  await receive({type:"blueprintReview",applicationId:next,bindings:[],specification:draft});
  expect(transport.mock.calls[1][0].url).toBe(backend+"/thorapi/applications/"+id+"/openapi/consumers?specId="+rev+"&etag="+doc.etag);
  const review=post.mock.calls.map(([m])=>m).find(m=>m.type==="blueprintImpact");
  expect(review.rows[0]).toMatchObject({route:"GET /invoices",kind:"Removed",consumers:[{workflowId:next,workflowVersionId:id,executionId:rev,index:0}]});
  await receive({type:"blueprintInspectConsumer",reviewId:"wrong",index:0,workflowId:id});
  expect(navigate).not.toHaveBeenCalled();
  await receive({type:"blueprintInspectConsumer",reviewId:review.reviewId,index:0,workflowId:id});
  expect(navigate).toHaveBeenCalledWith({backend,workflowId:next,workflowVersionId:id,executionId:rev});
  await receive({type:"blueprintInspectConsumer",reviewId:review.reviewId,index:0,versionOnly:true});
  expect(navigate).toHaveBeenLastCalledWith({backend,workflowId:next,workflowVersionId:id});
});
