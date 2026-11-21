import { randomUUID } from "node:crypto";
import { compareBlueprintOperations, readBlueprintConsumers, type Consumer } from "../../services/blueprintContractImpact";
import { openWorkflowStudioTarget } from "../../integrations/workflows/workflowStudioNavigation";
import * as vscode from "vscode";
import path from "path";
import * as yaml from "js-yaml";
import { getSecret } from "@core/storage/state";
import { downloadApplicationArtifact } from "@services/applicationArtifactDownload";
import { getValkyrLabsRtkApiClient, ValkyrLabsApiError } from "@services/valkyrai/ValkyrLabsRtkApi";
import { getValkyraiBasePath } from "@utils/serverValkyraiHost";
import { checkedDocument, parseProjectSpecification, PROJECT_UUID, ProjectBlueprintDocument, specificationHash } from "../../services/projectBlueprintSync";
import { hostedBlueprintHtml } from "./hostedBlueprintHtml";
import { blueprintGenerationTarget } from "../../services/blueprintGenerationTarget";
import { resolveThorapiFolderPath } from "@utils/thorapi";
import { canonicalProjectFolder } from "../../services/generatedProjectInstall";
import { loadLocalBlueprint } from "./localBlueprint";

export interface OpenAPIEditorOptions {
  applicationId?: string;
  applicationName?: string;
  deploymentUrl?: string; // older callers; never used as a browser destination
  selectedWorkspace?: vscode.Uri;
  selectedProject?: vscode.Uri;
  preferWorkspaceBlueprint?: boolean; // explicit Apps action; external deep links stay canonical-only
}
const filters = { "OpenAPI documents": ["yaml", "yml", "json"] };
const limit = 4 * 1024 * 1024;
const baselineUnavailable = "Could not check the saved revision. You can edit or download the local draft.";
const revisionConflict = "The saved Blueprint differs from this checkout’s base. Compare it with your draft before publishing.";
const blank = () => ({openapi:"3.0.3",info:{title:"Untitled API",version:"1.0.0"},paths:{}});
const asSpec = (value: unknown) => parseProjectSpecification(Buffer.from(JSON.stringify(value), "utf8"));
const isRevisionConflict = (error: unknown) => error instanceof ValkyrLabsApiError && error.status === 409;
const operationError = (error: unknown) => isRevisionConflict(error)
  ? "The Blueprint changed elsewhere. Your draft was kept; compare it with the latest saved Blueprint before publishing."
  : error instanceof Error ? error.message : "Blueprint operation failed.";

export class OpenAPIEditorPanel {
  static readonly viewType = "valoride.openapi.editor";
  private static readonly panels = new Map<string, vscode.WebviewPanel>();

  static open(context: vscode.ExtensionContext, options: OpenAPIEditorOptions = {}) {
    const { applicationId, selectedWorkspace } = options;
    if (applicationId !== undefined && (typeof applicationId !== "string" || !PROJECT_UUID.test(applicationId))) {
      void vscode.window.showErrorMessage("Select a valid ValkyrAI Application to edit its Blueprint.");
      return;
    }
    const backend = getValkyraiBasePath();
    const useLocal = Boolean(options.selectedProject || options.preferWorkspaceBlueprint);
    const key = JSON.stringify([backend,applicationId,selectedWorkspace?.fsPath,options.selectedProject?.fsPath,useLocal]);
    const existing = this.panels.get(key);
    if (existing) { existing.reveal(vscode.ViewColumn.Active); return; }
    const panel = vscode.window.createWebviewPanel(this.viewType,
      options.applicationName ? `Blueprint · ${options.applicationName}` : "Blueprint",
      vscode.ViewColumn.Active, {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[]});
    this.panels.set(key, panel);
    let active = true, busy = false, approvedHost = false, originalSession: string | undefined, canonical: ProjectBlueprintDocument | undefined;
    let filename = "openapi.yaml";
    let currentLoad: string | undefined, documentLoaded = false, localFile: vscode.Uri | undefined;
    let checkLocalBaseline: ((retry?: boolean) => Promise<void>) | undefined;
    let needsConflictReview = false;
    let reviewedConflict: { saved: ProjectBlueprintDocument; draftHash: string } | undefined;
    const diffScheme = `valoride-blueprint-diff-${randomUUID()}`;
    const diffDocuments = new Map<string, string>();
    let diffProvider: vscode.Disposable | undefined;
    let impactReview: {id:string; targets:Consumer[]} | undefined;
    const assertSession = async () => {
      if (!active || getValkyraiBasePath() !== backend) throw new Error("The backend changed or the editor closed. Reopen Blueprint from the original Application.");
      const token = await getSecret(context,"jwtToken");
      if (!active || getValkyraiBasePath() !== backend || !token || (originalSession && originalSession !== token))
        throw new Error("Your ValorIDE session changed. Reopen Blueprint after signing in to the original account.");
      originalSession = token;
      return token;
    };
    const openSession = applicationId ? assertSession().then(() => undefined, (e: unknown) => e) : Promise.resolve(undefined);
    const check = async () => {
      if (!active) throw new Error("Blueprint is closed.");
      if (applicationId) { const failure = await openSession; if (failure) throw failure; await assertSession(); }
    };
    const endpoint = `${backend}/thorapi/applications/${applicationId}/openapi`;
    const headers = () => ({Authorization:`Bearer ${originalSession}`});
    const readCanonical = async (id: string, isCurrent: () => boolean) => {
      await check();
      if (!isCurrent()) throw new Error("Blueprint load was superseded.");
      const result = await getValkyrLabsRtkApiClient().request<ProjectBlueprintDocument>({
        url:endpoint, headers:headers(), redirect:"error", responseType:"json", maxResponseBytes:8*1024*1024, timeoutMs:12_000,
      });
      await check();
      return checkedDocument(result.data,id);
    };
    const compareSavedDraft = async (saved: ProjectBlueprintDocument, draft: Record<string, unknown>) => {
      diffProvider ??= vscode.workspace.registerTextDocumentContentProvider(diffScheme, {
        provideTextDocumentContent: uri => diffDocuments.get(uri.toString()),
      });
      const reviewId = randomUUID();
      const before = vscode.Uri.parse(`${diffScheme}:/${reviewId}/saved.yaml`);
      const after = vscode.Uri.parse(`${diffScheme}:/${reviewId}/draft.yaml`);
      diffDocuments.clear();
      diffDocuments.set(before.toString(), yaml.dump(saved.specification,{noRefs:true,sortKeys:true,lineWidth:120}));
      diffDocuments.set(after.toString(), yaml.dump(draft,{noRefs:true,sortKeys:true,lineWidth:120}));
      await vscode.commands.executeCommand("vscode.diff", before, after, "Saved Blueprint ↔ Current draft", { preview: true });
    };
    const watchers = [
      context.secrets?.onDidChange(e => { if (applicationId && e.key === "jwtToken") panel.dispose(); }),
      vscode.workspace.onDidChangeConfiguration?.(e => { if (e.affectsConfiguration("valoride.valkyrai.host")) panel.dispose(); }),
    ];
    panel.onDidDispose(() => {
      active = false; watchers.forEach(it => it?.dispose());
      diffProvider?.dispose();
      diffDocuments.clear();
      this.panels.delete(key);
    });
    panel.webview.onDidReceiveMessage(async m => {
      if (!active || busy || typeof m?.loadId !== "string" || !/^[a-f0-9]{32}$/.test(m.loadId)) return;
      const loadId = m.loadId;
      const isCurrent = () => active && currentLoad === loadId;
      const post = async (message: Record<string, unknown>) => { if (isCurrent()) await panel.webview.postMessage({...message,loadId}); };
      const requireConflictReview = async (availability = revisionConflict) => {
        canonical = undefined;
        needsConflictReview = true;
        reviewedConflict = undefined;
        checkLocalBaseline = undefined;
        await post({type:"blueprintAvailability",publishable:false,conflict:true,availability});
      };

      if (m.type === "blueprintRetryBaseline") {
        if (isCurrent() && documentLoaded && !canonical) await checkLocalBaseline?.(true);
        return;
      }
      if (m.type === "blueprintLoad") {
        if (currentLoad === loadId) return;
        currentLoad = loadId;
        documentLoaded = false;
        canonical = undefined;
        localFile = undefined;
        checkLocalBaseline = undefined;
        needsConflictReview = false;
        reviewedConflict = undefined;
        filename = "openapi.yaml";
        impactReview = undefined;
        try {
          await check();
          if (!isCurrent()) return;
          if (applicationId && !approvedHost && new URL(backend).origin !== "https://api-0.valkyrlabs.com") {
            const choice = await vscode.window.showWarningMessage("Open this server's Blueprint in the hosted ValkyrLabs editor?",
              {modal:true,detail:`The selected document for ${new URL(backend).origin} will be displayed by valkyrlabs.com. Your session credentials remain in ValorIDE.`},"Open hosted editor");
            if (!isCurrent()) return;
            if (choice !== "Open hosted editor") { panel.dispose(); return; }
            await check(); approvedHost = true;
          }
          const local = applicationId && useLocal && await loadLocalBlueprint(applicationId, backend, options.selectedProject);
          await check();
          if (!isCurrent()) return;
          if (applicationId && local) {
            if (!vscode.workspace.isTrusted) throw new Error("Trust the workspace before opening its local Blueprint.");
            localFile = local.uri;
            filename = path.basename(local.uri.fsPath);
            // Do not reload the iframe or rebase the draft when the API recovers.
            let checking = false;
            const { binding } = local;
            if (!binding.pending) checkLocalBaseline = async (retry = false) => {
              if (checking || !isCurrent()) return;
              checking = true;
              try {
                if (retry) await post({type:"blueprintAvailability",publishable:false,availability:"Checking the saved revision…"});
                const saved = await readCanonical(applicationId,isCurrent);
                if (!isCurrent()) return;
                const savedHash = specificationHash(saved.specification);
                // Formatting or ETag churn on identical content is not a conflict.
                if (binding.etag !== saved.etag && binding.baselineHash !== savedHash &&
                    specificationHash(local.specification) !== savedHash) {
                  await requireConflictReview();
                  return;
                }
                canonical = saved;
                await post({type:"blueprintAvailability",publishable:true});
              } catch {
                await post({type:"blueprintAvailability",publishable:false,retry:true,availability:baselineUnavailable});
              } finally { checking = false; }
            };
            documentLoaded = true;
            await post({type:"blueprintLoaded",document:{specification:local.specification},localFilename:filename,publishable:false,
              availability:local.binding.pending ? "Finish the pending Blueprint synchronization before publishing." : "Checking the saved revision…"});
            if (isCurrent()) await checkLocalBaseline?.();
            return;
          }
          if (!applicationId) {
            documentLoaded = true;
            await post({type:"blueprintLoaded",document:{specification:blank()},publishable:false});
            return;
          }
          const saved = await readCanonical(applicationId,isCurrent);
          if (!isCurrent()) return;
          canonical = saved;
          filename = path.basename(saved.filename);
          documentLoaded = true;
          await post({type:"blueprintLoaded",document:{specification:saved.specification},publishable:true});
        } catch (error) {
          await post({type:"blueprintError",error:operationError(error)});
        }
        return;
      }

      if (!isCurrent() || !documentLoaded || !["blueprintImport","blueprintExport","blueprintSave","blueprintReview","blueprintInspectConsumer"].includes(m.type)) return;
      busy = true;
      try {
        await check();
        if (m.type !== "blueprintInspectConsumer") impactReview = undefined;
        if (m.type === "blueprintReview") {
          if (!canonical || !applicationId) throw new Error("Open the Blueprint from its saved Application to inspect impact.");
          const draft = asSpec(m.specification);
          const params = new URLSearchParams({specId:canonical.specId, etag:canonical.etag});
          let consumers:Consumer[] = [], partial = true, lookupAvailable = false;
          try {
            const response = await getValkyrLabsRtkApiClient().request<unknown>({
              url:endpoint+"/consumers?"+params,headers:headers(),redirect:"error",responseType:"json",maxResponseBytes:512*1024,
            });
            const registry=readBlueprintConsumers(response.data, {applicationId,specId:canonical.specId,etag:canonical.etag});
            consumers=registry.bindings; partial=registry.truncated; lookupAvailable=true;
          } catch (error) {
            if (error instanceof ValkyrLabsApiError && typeof error.status === "number" && [401,403,409].includes(error.status)) throw error;
          }
          await check();
          const impact=compareBlueprintOperations(canonical.specification,draft,consumers);
          const review={id:randomUUID(),targets:[] as Consumer[]};
          const rows=impact.rows.map((row)=>({...row,consumers:row.consumers.map((target)=>{
            const index=review.targets.push(target)-1;
            return {index,workflowId:target.workflowId,workflowVersionId:target.workflowVersionId,executionId:target.executionId};
          })}));
          impactReview=review;
          await post({type:"blueprintImpact",reviewId:review.id,baseline:canonical.etag,draftHash:specificationHash(draft),
            total:impact.total,truncated:impact.truncated,unresolved:impact.unresolved,partial,lookupAvailable,rows});
        } else if (m.type === "blueprintInspectConsumer") {
          if (!applicationId || !impactReview || m.reviewId!==impactReview.id || !Number.isInteger(m.index) || m.index<0) return;
          const target=impactReview.targets[m.index];
          if (!target) return;
          await check();
          await openWorkflowStudioTarget({backend,workflowId:target.workflowId,...(target.workflowVersionId?{workflowVersionId:target.workflowVersionId}:{}),
            ...(target.executionId && m.versionOnly !== true ? {executionId:target.executionId} : {})});
          await post({type:"blueprintNotice",text:"Opened the registered workflow in Studio."});
        } else if (m.type === "blueprintImport") {
          const chosen = await vscode.window.showOpenDialog({title:"Load a local file in the ValkyrLabs hosted Blueprint editor",filters,canSelectMany:false,defaultUri:localFile});
          if (!chosen?.length) { await post({type:"blueprintNotice",text:"Upload cancelled. Draft unchanged."}); return; }
          const file=chosen[0];
          if (file.scheme !== "file" || (await vscode.workspace.fs.stat(file)).size > limit) throw new Error("Choose a local OpenAPI YAML or JSON file no larger than 4 MiB.");
          const spec = parseProjectSpecification(Buffer.from(await vscode.workspace.fs.readFile(file)));
          await check(); filename = path.basename(file.fsPath);
          if (reviewedConflict) await requireConflictReview();
          await post({type:"blueprintImported",document:{specification:spec}});
        } else if (m.type === "blueprintExport") {
          const spec = asSpec(m.specification);
          const base = selectedWorkspace || vscode.workspace.workspaceFolders?.[0]?.uri;
          const target = await vscode.window.showSaveDialog({title:"Download the current Blueprint draft",filters,
            ...(base ? {defaultUri:vscode.Uri.joinPath(base,path.basename(filename))} : {})});
          if (!target) { await post({type:"blueprintNotice",text:"Download cancelled."}); return; }
          if (target.scheme !== "file" || !/\.(?:json|ya?ml)$/i.test(target.fsPath)) throw new Error("Save the local file with a .yaml, .yml or .json extension.");
          await check();
          await vscode.workspace.fs.writeFile(target,Buffer.from(/\.json$/i.test(target.fsPath)?JSON.stringify(spec,null,2)+"\n":yaml.dump(spec,{noRefs:true,lineWidth:120})));
          await post({type:"blueprintNotice",text:`Downloaded ${path.basename(target.fsPath)}.`});
        } else {
          if (!applicationId || !vscode.workspace.isTrusted || (!canonical && !needsConflictReview))
            throw new Error("Load the selected Application and check its saved revision before publishing from a trusted workspace.");
          const spec=asSpec(m.specification);
          const draftHash=specificationHash(spec);
          const regenerate=m.regenerate===true;
          if (needsConflictReview && reviewedConflict?.draftHash !== draftHash) {
            // Review authority is native and scoped to one exact draft snapshot. Edits after
            // the diff was opened require another comparison, never a silent rebase.
            reviewedConflict = undefined;
            const saved = await readCanonical(applicationId,isCurrent);
            if (!isCurrent()) return;
            if (!vscode.workspace.isTrusted) throw new Error("Trust this workspace before reviewing the draft.");
            if (draftHash === specificationHash(saved.specification)) {
              needsConflictReview = false;
              canonical = saved;
              await post({type:"blueprintAvailability",publishable:true});
            } else {
              await compareSavedDraft(saved,spec);
              await check();
              if (!isCurrent()) return;
              if (!vscode.workspace.isTrusted) throw new Error("Trust this workspace before publishing the reviewed draft.");
              reviewedConflict = {saved,draftHash};
              await post({type:"blueprintAvailability",publishable:false,conflict:true,reviewed:true,
                availability:"Reconcile changes in Source, then confirm the reviewed draft. Further edits require a new comparison."});
              await post({type:"blueprintNotice",text:"Opened a read-only comparison. Nothing was published."});
              return;
            }
          }
          const reviewed = needsConflictReview ? reviewedConflict : undefined;
          const baseline = reviewed?.saved ?? canonical;
          if (!baseline) throw new Error("Compare the draft with the latest saved Blueprint before publishing.");
          let destination=selectedWorkspace;
          let projectRoot:string|undefined;
          let confirmedInstallRoot:string|undefined;
          if (regenerate) {
            if (!vscode.workspace.workspaceFolders?.length) throw new Error("Open a local workspace to receive the regenerated app.");
            if (!destination && vscode.workspace.workspaceFolders.length > 1) {
              destination=(await vscode.window.showWorkspaceFolderPick({placeHolder:"Choose the workspace for this regenerated application"}))?.uri;
              if (!destination) { await post({type:"blueprintNotice",text:"Regeneration cancelled; draft retained."}); return; }
            }
            destination ||= vscode.workspace.workspaceFolders[0].uri;
            if (destination.scheme !== "file") throw new Error("Choose a local workspace to receive the generated files.");
            const artifactParent=resolveThorapiFolderPath(destination.fsPath);
            const {title,version}=spec.info as {title:string;version:string};
            projectRoot=await blueprintGenerationTarget(destination.fsPath,options.selectedProject?.fsPath,applicationId,title,version,backend,artifactParent);
            confirmedInstallRoot=projectRoot || path.resolve(artifactParent,canonicalProjectFolder(title,version));
            const choice=await vscode.window.showWarningMessage(`Save and regenerate ${options.applicationName || applicationId}?`,
              {modal:true,detail:(reviewed ? "This replaces the saved Blueprint with the reviewed draft. Cancel if the draft is missing saved changes you want to keep.\n\n" : "") +
                `Generate the project from this Blueprint revision in ${confirmedInstallRoot}. A successful generation may use credits.`},"Save and regenerate");
            if (choice!=="Save and regenerate") { await post({type:"blueprintNotice",text:"Regeneration cancelled; draft retained."}); return; }
          } else if (reviewed) {
            const choice=await vscode.window.showWarningMessage("Replace the saved Blueprint with the reviewed draft?",
              {modal:true,detail:"Cancel if the draft is missing saved changes you want to keep. Your local file is not changed."},"Save reviewed draft");
            if (choice!=="Save reviewed draft") { await post({type:"blueprintNotice",text:"Save cancelled; draft retained."}); return; }
          }
          await check();
          if (!isCurrent() || !vscode.workspace.isTrusted) throw new Error("Reopen the Blueprint in the original trusted workspace before publishing.");
          // Never take an ETag or application id from the frame. A stale save is a
          // conflict, not permission to overwrite the newer server document.
          let savedRevision = baseline;
          if (draftHash !== specificationHash(baseline.specification)) {
            try {
              const saved=await getValkyrLabsRtkApiClient().request<ProjectBlueprintDocument>({url:endpoint,method:"PUT",headers:headers(),
                json:{filename,expectedEtag:baseline.etag,specification:spec},responseType:"json",redirect:"error",maxResponseBytes:8*1024*1024});
              await check(); savedRevision=checkedDocument(saved.data,applicationId);
            } catch (error) {
              if (!isRevisionConflict(error)) throw error;
              await requireConflictReview("The saved Blueprint changed again. Compare the latest saved version before publishing.");
              await post({type:"blueprintNotice",text:"Your draft was kept. Nothing was regenerated."});
              return;
            }
            if (specificationHash(savedRevision.specification) !== draftHash) {
              await requireConflictReview("The server returned a different Blueprint than the draft. Compare the latest saved version before publishing.");
              await post({type:"blueprintNotice",text:"Your draft was kept. Nothing was regenerated."});
              return;
            }
          }
          canonical = savedRevision;
          if (needsConflictReview) {
            needsConflictReview = false;
            reviewedConflict = undefined;
            await post({type:"blueprintAvailability",publishable:true});
          }
          await post({type:"blueprintSaved",regenerating:regenerate});
          if (regenerate) {
            const artifact=await downloadApplicationArtifact({applicationId,applicationName:String((canonical.specification.info as any).title),
              expectedSpecId:canonical.specId, selectedWorkspace:destination, selectedProjectRoot:projectRoot,confirmedInstallRoot,
              applicationVersion:String((canonical.specification.info as any).version),
              jwtToken:await assertSession(), assertCurrent:check,
              recoveryDirectory:context.globalStorageUri && path.join(context.globalStorageUri.fsPath,"generation-recovery"),
              onProgress:async status=>post({type:"blueprintProgress",status})});
            await check(); await post({type:"blueprintGenerated",artifact:{extractedPath:artifact.extractedPath}});
          }
        }
      } catch(error) {
        if (m.type === "blueprintSave" && needsConflictReview) {
          if (!reviewedConflict) await requireConflictReview();
          await post({type:"blueprintNotice",text:operationError(error)});
        } else {
          await post({type:"blueprintError",error:operationError(error)});
        }
      } finally { busy=false; }
    });
    panel.webview.html=hostedBlueprintHtml(Boolean(applicationId));
  }
}
