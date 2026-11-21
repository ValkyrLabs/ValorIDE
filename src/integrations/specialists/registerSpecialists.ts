import * as vscode from "vscode";
import type { Controller } from "@core/controller";
import { installedSpecialistCatalog } from "./SpecialistCatalog";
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
        const installed = await catalog.list();
        if (!installed.length) {
          await vscode.window.showInformationMessage(
            "No installed specialists found. Add <skill-name>/SKILL.md to ~/.valoride/skills or ~/.codex/skills.",
          );
          return;
        }
        const pick = await vscode.window.showQuickPick(
          installed.map((skill) => ({
            label: skill.id,
            description: skill.source,
            detail: skill.description,
            skill,
          })),
          {
            title: "Installed Specialists",
            placeHolder: "Choose one skill for this conversation",
            matchOnDetail: true,
          },
        );
        if (!pick) return;
        const brief = await vscode.window.showInputBox({
          title: `Start ${pick.skill.id}`,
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
        const profile = await catalog.load(
          pick.skill.id,
          undefined,
          pick.skill,
        );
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
