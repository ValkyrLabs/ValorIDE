import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { getGlobalState } from "@core/storage/state";
import { readBoundCredential } from "@services/auth/OriginBoundCredentials";
import type { TenantContext } from "@services/auth/tenantContext";
import {
  GrayMatterClient,
  GrayMatterClientError,
} from "@services/graymatter/GrayMatterClient";
import { getCredentialRevision } from "@shared/CredentialOrigin";
import { getValkyraiBasePath } from "@utils/serverValkyraiHost";
import { presentMemoryReceipt } from "./memoryReceipt";
import type { GrayMatterSessionState } from "@services/graymatter/GrayMatterSessionService";
import { loadPendingGrayMatterWrites } from "@services/graymatter/GrayMatterMemoryQueueStorage";

export class GrayMatterMemoryPanel {
  static readonly viewType = "valoride.graymatter.memoryPanel";

  static async open(
    context: vscode.ExtensionContext,
    getTenantContext: () => Promise<TenantContext>,
  ): Promise<void> {
    const panel = vscode.window.createWebviewPanel(
      GrayMatterMemoryPanel.viewType,
      "GrayMatter Memory Browser",
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      },
    );
    const backend = getValkyraiBasePath();
    let active = true;
    let latestRead = 0;
    const current = () => active && getValkyraiBasePath() === backend;
    const client = new GrayMatterClient({
      baseUrl: backend,
      getAuthToken: () => readBoundCredential(context, "jwtToken", backend),
      getTenantContext,
      requestTimeoutMs: 10_000,
    });
    const subscriptions = [
      context.secrets.onDidChange(async (event) => {
        if (
          ["jwtToken", "credentialOrigin:jwtToken", "tenantContext"].includes(
            event.key,
          )
        ) {
          latestRead++;
          if (current())
            await panel.webview.postMessage({ type: "clearReceipt" });
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("valoride.valkyrai.host"))
          panel.dispose();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => panel.dispose()),
      panel.webview.onDidReceiveMessage(async (message: unknown) => {
        if (
          !current() ||
          !message ||
          typeof message !== "object" ||
          !("type" in message)
        )
          return;
        if (message.type === "signIn") {
          await vscode.commands.executeCommand(
            "workbench.view.extension.valoride-activitybar",
          );
          await vscode.commands.executeCommand("valoride.accountButtonClicked");
          return;
        }
        if (
          message.type !== "readMemory" ||
          !("reference" in message) ||
          typeof message.reference !== "string" ||
          message.reference.length > 120
        )
          return;
        const sequence = ++latestRead;
        const revision = getCredentialRevision();
        let response;
        try {
          const entry = await client.readMemoryEntry(message.reference);
          response = { type: "receipt", ...presentMemoryReceipt(entry) };
        } catch (error) {
          const signIn =
            error instanceof GrayMatterClientError &&
            error.kind === "unauthenticated";
          const status =
            error instanceof TypeError
              ? "Enter a valid UUID or MemoryEntry:<UUID>."
              : signIn
                ? "Sign in to ValorIDE on the selected instance, then reopen this receipt."
                : error instanceof GrayMatterClientError &&
                    (error.status === 403 || error.status === 404)
                  ? "This receipt is unavailable to your account on this instance."
                  : "GrayMatter could not read this receipt. Check the selected instance and try again.";
          response = { type: "receiptError", status, signIn };
        }
        if (current() && sequence === latestRead) {
          await panel.webview.postMessage(
            getCredentialRevision() === revision
              ? response
              : { type: "clearReceipt" },
          );
        }
      }),
    ];
    panel.onDidDispose(() => {
      active = false;
      subscriptions.forEach((subscription) => subscription.dispose());
    });
    const html = await renderMemoryPanel(context, backend);
    if (current()) panel.webview.html = html;
  }
}

const renderMemoryPanel = async (
  context: vscode.ExtensionContext,
  backend: string,
) => {
  const nonce = randomBytes(18).toString("hex");
  const savedSession = (await getGlobalState(context, "grayMatterSession")) as
    | GrayMatterSessionState
    | undefined;
  const session = savedSession?.baseUrl === backend ? savedSession : undefined;
  const status = session?.status ?? "unauthenticated";
  const checkedAt = session?.checkedAt ?? "never";
  const capabilities = session?.capabilities;
  const pendingWrites = await loadPendingGrayMatterWrites(context);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GrayMatter Memory Browser</title>
  <style>
    body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); margin: 0; }
    main { padding: 16px; display: grid; gap: 16px; }
    header { display: flex; justify-content: space-between; align-items: center; gap: 12px; border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 12px; }
    h1 { font-size: 16px; margin: 0; }
    h2 { font-size: 13px; margin: 0 0 8px; color: var(--vscode-descriptionForeground); text-transform: uppercase; }
    section { border: 1px solid var(--vscode-panel-border); border-radius: 6px; padding: 12px; }
    .status { color: var(--vscode-descriptionForeground); font-size: 12px; }
    .empty { color: var(--vscode-descriptionForeground); margin: 0; }
    .queue { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .queue li { border-top: 1px solid var(--vscode-panel-border); padding-top: 8px; }
    .queue .meta { color: var(--vscode-descriptionForeground); font-size: 12px; }
    code { color: var(--vscode-textLink-foreground); }
    form, #result dl { display: grid; gap: 8px; }
    input, button { font: inherit; padding: 6px 8px; }
    input { width: 100%; box-sizing: border-box; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-panel-border)); }
    button { width: fit-content; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: none; cursor: pointer; }
    :focus-visible { outline: 2px solid var(--vscode-focusBorder); outline-offset: 2px; }
    dd { margin: 0; overflow-wrap: anywhere; user-select: text; }
    dt { color: var(--vscode-descriptionForeground); }
    #notice { overflow-wrap: anywhere; }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>GrayMatter Memory Browser</h1>
      <div class="status" id="memory-status">Status: <code>${escapeHtml(status)}</code> · Checked: ${escapeHtml(checkedAt)}</div>
    </header>
    <section>
      <h2>Open a memory receipt</h2>
      <p class="empty">Instance <code>${escapeHtml(backend)}</code></p>
      <form id="lookup">
        <label for="reference">MemoryEntry ID</label>
        <input id="reference" required maxlength="48" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="UUID or MemoryEntry:UUID" />
        <button type="submit">Open receipt</button>
      </form>
      <p id="notice" role="status" aria-live="polite"></p>
      <button id="sign-in" type="button" hidden>Sign in to this instance</button>
      <div id="result"></div>
    </section>
    <section id="org-capabilities">
      <h2>Org Memories</h2>
      <p class="empty">${capabilities?.memoryRead ? "Read access is available for RBAC-scoped org memories." : "No org memory read capability detected."}</p>
    </section>
    <section>
      <h2>My Memories</h2>
      <p class="empty">User-scoped entries remain isolated from project and organization scopes.</p>
    </section>
    <section>
      <h2>Session Log</h2>
      ${renderQueueSummary(pendingWrites.length)}
    </section>
  </main>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const form = document.getElementById("lookup");
    const ref = document.getElementById("reference");
    const notice = document.getElementById("notice");
    const signIn = document.getElementById("sign-in");
    const result = document.getElementById("result");
    form.addEventListener("submit", event => {
      event.preventDefault();
      result.replaceChildren();
      signIn.hidden = true;
      notice.textContent = "Reading receipt…";
      vscode.postMessage({type: "readMemory", reference: ref.value.trim()});
    });
    signIn.addEventListener("click", () => vscode.postMessage({type: "signIn"}));
    window.addEventListener("message", event => {
      const message = event.data;
      result.replaceChildren();
      signIn.hidden = true;
      if (message.type === "clearReceipt") {
        ref.value = "";
        notice.textContent = "Session changed. Enter a receipt ID to continue.";
        document.getElementById("memory-status").textContent = "Session changed";
        document.getElementById("org-capabilities").hidden = true;
      } else if (message.type === "receiptError") {
        notice.textContent = message.status;
        signIn.hidden = !message.signIn;
      } else if (message.type === "receipt") {
        notice.textContent = message.heading;
        const list = document.createElement("dl");
        message.fields.forEach(([name, value]) => {
          const key = document.createElement("dt"), field = document.createElement("dd");
          key.textContent = name;
          field.textContent = value;
          list.append(key, field);
        });
        result.append(list);
      }
    });
  </script>
</body>
</html>`;
};

// Legacy queued entries lack owner and backend provenance. Keep their content out of the browser.
const renderQueueSummary = (count: number) =>
  count
    ? `<p class="empty">${count} local memory write${count === 1 ? "" : "s"} queued for replay.</p>`
    : '<p class="empty">No pending memory writes.</p>';

const escapeHtml = (value: string) =>
  value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
