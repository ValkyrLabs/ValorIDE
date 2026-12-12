import fs from "node:fs/promises";
import path from "node:path";
import * as vscode from "vscode";
import { assertNoProjectLinks } from "../../services/generatedProjectInstall";
import { normalizeBlueprintBackend, parseProjectSpecification, PROJECT_UUID, readBlueprintProjectFile, readProjectBlueprintState } from "../../services/projectBlueprintSync";
import { resolveThorapiFolderPath } from "@utils/thorapi";

const inWorkspace = (root: string, candidate: string) => {
  const relative = path.relative(root, candidate);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
};

async function installedDirectories(output: string): Promise<string[]> {
  const children = async (root: string) => {
    try {
      await assertNoProjectLinks(root);
      return (await fs.readdir(root, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => path.join(root, entry.name));
    } catch { return []; }
  };
  const direct = await children(output);
  // Older downloads may be nested under their application UUID.
  const nested = await Promise.all(direct.filter(root => PROJECT_UUID.test(path.basename(root))).map(children));
  return [...direct, ...nested.flat()];
}

/** An Apps card only supplies an app ID. Resolve the path from trusted workspace metadata,
 * giving an explicitly selected project (or a bound workspace root) priority over downloads. */
export async function loadLocalBlueprint(applicationId: string, backend: string, selectedProject?: vscode.Uri) {
  if (!vscode.workspace.isTrusted) return undefined;
  const workspaceRoots = () => (vscode.workspace.workspaceFolders ?? []).filter(f => f.uri.scheme === "file").map(f => f.uri.fsPath);
  const roots = workspaceRoots();
  const normalized = normalizeBlueprintBackend(backend);
  const bindingFor = async (root: string) => {
    const binding = await readProjectBlueprintState(root).catch(error => {
      if (selectedProject) throw error;
      return undefined; // An unrelated workspace must not prevent opening this app.
    });
    if (!binding) return undefined;
    if (binding.applicationId.toLowerCase() === applicationId.toLowerCase() &&
        (binding.backend ? normalizeBlueprintBackend(binding.backend) === normalized : Boolean(selectedProject))) {
      return { root, binding };
    }
    if (selectedProject) throw new Error("The selected project is bound to another Application or ValkyrAI backend.");
    return undefined;
  };
  let candidates = roots;
  if (selectedProject) {
    if (selectedProject.scheme !== "file" || !roots.some(root => inWorkspace(root, selectedProject.fsPath)))
      throw new Error("Open the selected local project in this workspace before editing its Blueprint.");
    candidates = [selectedProject.fsPath];
  }
  const matching = async (paths: string[]) =>
    (await Promise.all([...new Set(paths)].map(bindingFor))).filter(match => match !== undefined);
  let matches = await matching(candidates);
  if (!selectedProject && !matches.length) {
    const installed = await Promise.all(roots.map(root => {
      const output = resolveThorapiFolderPath(root);
      return inWorkspace(root, output) ? installedDirectories(output) : [];
    }));
    matches = await matching(installed.flat());
  }
  if (matches.length > 1) throw new Error("Multiple local Blueprints match this Application. Open Edit Blueprint on the intended project in the Applications view.");
  const match = matches[0];
  if (!match) return undefined;
  const { root, binding } = match;
  try {
    const bytes = await readBlueprintProjectFile(root, binding.specificationPath, 4 * 1024 * 1024);
    const specification = parseProjectSpecification(bytes);
    if (!vscode.workspace.isTrusted || !workspaceRoots().some(workspace => inWorkspace(workspace, root)))
      throw new Error("The workspace changed while reading the local Blueprint.");
    return { binding, specification, uri: vscode.Uri.file(path.join(root, binding.specificationPath)) };
  } catch (error) {
    if (error.code === "ENOENT") throw new Error(`The bound local Blueprint (${binding.specificationPath}) is missing. Restore it in the project and reload the editor.`);
    throw error;
  }
}
