import * as vscode from "vscode";
import type { Controller } from "@core/controller";
import {
  installedSpecialistCatalog,
  SpecialistNotInstalledError,
} from "./SpecialistCatalog";
import { hostedExpertSkills } from "./HostedExpertSkills";
import { validateSpecialistBrief } from "./specialistContract";

export function registerSpecialists(
  context: vscode.ExtensionContext,
  getController: () => Controller | undefined,
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("valoride.specialists.start", async () => {
      try {
        const workspace = vscode.workspace.workspaceFolders?.[0]?.uri;
        if (!vscode.workspace.isTrusted || workspace?.scheme !== "file") {
          throw new Error(
            "Open and trust a local workspace before starting a specialist session.",
          );
        }
        if (getController()?.task)
          throw new Error(
            "Use New Task to leave the current ValorIDE chat before starting a specialist session.",
          );
        const catalog = installedSpecialistCatalog();
        const hosted = hostedExpertSkills(context);
        const [installed, available] = await Promise.all([
          catalog.list(),
          hosted.list().catch(() => undefined),
        ]);
        const installedIds = new Set(installed.map((skill) => skill.id));
        const options = [
          ...installed.map((skill) => ({
            id: skill.id,
            label: skill.id,
            description: skill.source,
            detail: skill.description,
            installed: skill,
          })),
          ...(available ?? [])
            .filter(({ id }) => !installedIds.has(id))
            .map(({ id, name }) => ({
              id,
              label: name,
              description: "Download from ValkyrAI",
              detail: id,
              installed: undefined,
            })),
        ];
        if (!options.length) {
          await vscode.window.showInformationMessage(
            available === undefined
              ? "No local expert skills found, and the ValkyrAI catalog could not be loaded. Check the selected backend and try again."
              : "No expert skills are available. Sign in to ValkyrAI or install a local SKILL.md.",
          );
          return;
        }
        const pick = await vscode.window.showQuickPick(options, {
          title: "Choose an Expert",
          placeHolder: "Select an expert to use or install its skill",
          matchOnDetail: true,
        });
        if (!pick) return;
        if (
          !vscode.workspace.isTrusted ||
          vscode.workspace.workspaceFolders?.[0]?.uri.toString() !==
            workspace.toString()
        ) {
          throw new Error(
            "The expert workspace changed. Start again in the new workspace.",
          );
        }
        const download = () =>
          vscode.window.withProgress(
            {
              location: vscode.ProgressLocation.Notification,
              title: `Preparing ${pick.label}'s skill…`,
            },
            () => hosted.open(pick.id),
          );
        const profile = pick.installed
          ? await catalog
              .load(pick.id, undefined, pick.installed)
              .catch((error: unknown) => {
                if (
                  error instanceof SpecialistNotInstalledError &&
                  available?.some(({ id }) => id === pick.id)
                ) {
                  return download();
                }
                throw error; // Never replace invalid, changed, or linked local files.
              })
          : await download();
        const brief = await vscode.window.showInputBox({
          title: `Start ${pick.label}`,
          prompt:
            "Give a goal, relevant workspace paths, and what done looks like.",
          ignoreFocusOut: true,
          validateInput(value) {
            try {
              validateSpecialistBrief(value);
              return undefined;
            } catch (error) {
              return (error as Error).message;
            }
          },
        });
        if (!brief) return;
        profile.assertHostedSession?.();
        if (!getController())
          await vscode.commands.executeCommand(
            "valoride-dev.SidebarProvider.focus",
          );
        const controller = getController();
        if (!controller)
          throw new Error(
            "Open the ValorIDE sidebar before starting a specialist session.",
          );
        if (
          !vscode.workspace.isTrusted ||
          vscode.workspace.workspaceFolders?.[0]?.uri.toString() !==
            workspace.toString()
        ) {
          throw new Error(
            "The specialist workspace changed. Start again in the new workspace.",
          );
        }
        await controller.initTask(
          brief,
          undefined,
          undefined,
          undefined,
          undefined,
          profile,
        );
        await controller.postMessageToWebview({
          type: "action",
          action: "chatButtonClicked",
        });
        await controller.postStateToWebview();
      } catch (error) {
        await vscode.window.showErrorMessage(
          error instanceof Error
            ? error.message
            : "Cannot start the specialist session.",
        );
      }
    }),
  );
}
