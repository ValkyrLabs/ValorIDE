import React from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import ChatRow, {
  ChatRowContent,
  CompletionSummaryCard,
  API_REQUEST_TIMEOUT_MS,
} from "../ChatRow";
import { ExtensionStateContextProvider } from "@thorapi/context/ExtensionStateContext";
const ProviderAny = ExtensionStateContextProvider as any;

vi.mock("@vscode/webview-ui-toolkit/react", () => {
  const component =
    (Tag: any = "div") =>
    (props: any) => <Tag {...props} />;
  const baseMocks = {
    useTheme: () => ({ themeType: "light" }),
    VSCodeBadge: component("span"),
    VSCodeProgressRing: component("div"),
    VSCodeButton: component("button"),
  };
  return new Proxy(baseMocks, {
    get(target, prop) {
      if (prop in target) return (target as any)[prop];
      if (typeof prop === "string" && prop.startsWith("VSCode")) {
        return component("div");
      }
      return undefined;
    },
  });
});

vi.mock("@thorapi/context/ExtensionStateContext", () => {
  const mockExtensionState = {
    version: "test",
    valorideMessages: [],
    taskHistory: [],
    apiConfiguration: {},
    telemetrySetting: undefined,
    chatSettings: {},
    jwtToken: undefined,
    mcpServers: [],
    mcpMarketplaceCatalog: { items: [] },
  };
  const Context = React.createContext(mockExtensionState);
  const ProviderAny: React.FC<{
    children: any;
    value?: Partial<typeof mockExtensionState>;
  }> = ({ children, value }) => {
    Object.assign(mockExtensionState, value ?? {});
    return (
      <Context.Provider value={mockExtensionState}>{children}</Context.Provider>
    );
  };
  return {
    useExtensionState: () => mockExtensionState,
    ExtensionStateContextProvider: ProviderAny,
  };
});

vi.mock("@thorapi/components/chat/TaskHeader", () => ({
  highlightText: (text: string) => text,
  default: () => null,
}));

vi.mock("@thorapi/components/common/MarkdownBlock", () => ({
  default: ({ markdown }: any) => <div>{markdown}</div>,
}));

vi.mock("@thorapi/components/common/CodeBlock", () => ({
  CODE_BLOCK_BG_COLOR: "var(--vscode-editor-background)",
  default: ({ source }: { source: string }) => (
    <pre>
      <code>{source}</code>
    </pre>
  ),
}));

vi.mock("@thorapi/components/chat/TaskFeedbackButtons", () => ({
  default: () => null,
}));

vi.mock("@thorapi/utils/vscode", () => ({
  vscode: {
    postMessage: vi.fn(),
  },
}));

describe("ChatRow Content - completion_result summary handling", () => {
  it("renders native procedure results in the existing tool row without reporting an unfinished workflow as complete", () => {
    const message = {
      type: "say",
      say: "tool",
      ts: Date.now(),
      text: JSON.stringify({
        tool: "useProcedure",
        content: JSON.stringify({
          phase: "result",
          action: "execute",
          result: {
            status: "procedure_started",
            procedureRef: "procedure:case:v1",
            workflow: { id: "execution-42", state: "WAITING_FOR_APPROVAL" },
          },
        }),
      }),
    } as any;
    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );
    expect(screen.getByText("Waiting for approval")).toBeTruthy();
    expect(screen.getByText("execution-42")).toBeTruthy();
    expect(screen.queryByText("Completed")).toBeNull();
  });

  it("renders the initial task prompt inside the generated report when a thin summary exists", () => {
    const initialPrompt = "Write a unit test for this function";

    const message = {
      type: "say",
      say: "completion_result",
      ts: Date.now(),
      text: initialPrompt,
      summaryMarkdown: `# Task: ${initialPrompt}\n\nStatus: Completed ✅\n`,
      summaryTitle: initialPrompt,
      summaryCompletedAt: new Date().toISOString(),
    } as any;

    render(
      <ProviderAny
        value={{
          valorideMessages: [{ text: initialPrompt }] as any,
        }}
      >
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    // The initial prompt is represented inside the generated report, not as a
    // duplicated free-floating message above it.
    expect(screen.getAllByText(initialPrompt)).toHaveLength(2);
    expect(screen.getByText(/Reported result:/)).toBeTruthy();

    // The summary card title should be visible
    expect(
      screen.getByText(`Completion Report — ${initialPrompt}`),
    ).toBeTruthy();
  });

  it("renders the ask/completion_result task prompt inside the generated report when a thin summary exists", () => {
    const initialPrompt = "Write a unit test for this function";

    const message = {
      type: "ask",
      ask: "completion_result",
      ts: Date.now(),
      text: initialPrompt,
      summaryMarkdown: `# Task: ${initialPrompt}\n\nStatus: Completed ✅\n`,
      summaryTitle: initialPrompt,
      summaryCompletedAt: new Date().toISOString(),
    } as any;

    render(
      <ProviderAny
        value={{
          valorideMessages: [{ text: initialPrompt }] as any,
        }}
      >
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    // The initial prompt is represented inside the generated report, not as a
    // duplicated free-floating message above it.
    expect(screen.getAllByText(initialPrompt)).toHaveLength(2);
    expect(screen.getByText(/Reported result:/)).toBeTruthy();
  });

  it("does not duplicate result text outside the report when a summary exists", () => {
    const initialPrompt = "Implement feature X";
    const resultText =
      "Implement feature X: Here is the resulting test code...";

    const message = {
      type: "say",
      say: "completion_result",
      ts: Date.now(),
      text: resultText,
      summaryMarkdown: `# Task: ${initialPrompt}\n\nStatus: Completed ✅\n`,
      summaryTitle: initialPrompt,
      summaryCompletedAt: new Date().toISOString(),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    // The result text is represented inside the report, not rendered twice.
    expect(screen.getAllByText(resultText)).toHaveLength(2);
    expect(screen.getByText(/Reported result:/)).toBeTruthy();

    // The summary card title should also be visible
    expect(
      screen.getByText(`Completion Report — ${initialPrompt}`),
    ).toBeTruthy();
  });

  it("renders completion details inside the report even when they match the summary title", () => {
    const text = "Refactor the database layer";
    const message = {
      type: "say",
      say: "completion_result",
      ts: Date.now(),
      text,
      summaryMarkdown: `# Task: ${text}\n\n## 🔧 Implementation Details\n- Refactored models\n- Added tests`,
      summaryTitle: text,
      summaryCompletedAt: new Date().toISOString(),
      summarySchemaVersion: 2,
      summaryOutcome: "outcome-uncertain",
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.getByText(/Refactored models/)).toBeTruthy();
    expect(screen.getByText(/Implementation Details/)).toBeTruthy();
    expect(screen.getByText(`Completion Report — ${text}`)).toBeTruthy();
  });

  it("rebuilds a legacy completion report with unverified claims instead of trusting its ship status", () => {
    const title = "Fix the completion report";
    const message = {
      type: "say",
      say: "completion_result",
      ts: Date.now(),
      text: "Completed the completion report fix.",
      summaryMarkdown: [
        "# 🎯 Fix the completion report — COMPLETE",
        "",
        "## 📊 Executive Summary",
        "- **What was built:** Full report rendering",
        "- **Status:** ✅ SHIPPED",
        "",
        "## 🔧 Implementation Details",
        "- Updated ChatRow completion card",
        "",
        "## ✅ Quality Gates",
        "- Tests passing",
        "",
        "## 📈 Before/After Comparison",
        "| Metric | Before | After |",
        "|--------|--------|-------|",
        "| Completion report | ❌ Title-only | ✅ Full report |",
        "",
        "## 🚀 Ship Status",
        "**Production-ready:** Yes",
      ].join("\n"),
      summaryTitle: title,
      summaryCompletedAt: new Date().toISOString(),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.getByText(`Completion Report — ${title}`)).toBeTruthy();
    expect(screen.getByText(/Executive Summary/)).toBeTruthy();
    expect(screen.getByText(/Implementation Details/)).toBeTruthy();
    expect(screen.getByText(/Quality Gates/)).toBeTruthy();
    expect(screen.getByText(/Before\/After Comparison/)).toBeTruthy();
    expect(screen.getByText(/Ship Status/)).toBeTruthy();
    expect(screen.getByText("Task Outcome Unverified")).toBeTruthy();
    expect(screen.queryByText(/✅ SHIPPED/)).toBeNull();
    expect(document.body.textContent).not.toContain("Production-ready: Yes");
    expect(screen.queryByText(/Tests passing/)).toBeNull();
  });

  it.each(["say", "ask"])(
    "does not infer proof from a legacy completion report without its original notes in a %s row",
    (type) => {
      const message = {
        type,
        [type]: "completion_result",
        ts: Date.now(),
        summaryTitle: "Old report",
        summaryMarkdown:
          "# Old report — COMPLETE\n\n## Executive Summary\n**Status:** ✅ SHIPPED\n\n## Quality Gates\n✅ Tests passing\n\n## Ship Status\n**Production-ready:** Yes",
      } as any;
      render(
        <ProviderAny>
          <ChatRowContent
            message={message}
            isExpanded={true}
            onToggleExpand={() => {}}
            lastModifiedMessage={message}
            isLast={true}
            onHeightChange={() => {}}
          />
        </ProviderAny>,
      );
      expect(screen.getByText("Task Outcome Unverified")).toBeTruthy();
      expect(document.body.textContent).not.toContain("✅ SHIPPED");
      expect(document.body.textContent).not.toContain("Production-ready: Yes");
      expect(document.body.textContent).not.toContain("✅ Tests passing");
    },
  );

  it("keeps a runtime failed completion outcome in a thin report despite earlier successful commands", () => {
    const evidenceRef = `valoride-command:${"c".repeat(64)}`;
    const message = {
      type: "say",
      say: "completion_result",
      ts: Date.now(),
      text: "Finished the repair.",
      summaryTitle: "Runtime result",
      summaryMarkdown: "# Runtime result\nStatus: Completed ✅",
      summarySchemaVersion: 2,
      summaryOutcome: "failed",
      summaryEvidenceRefs: [evidenceRef],
      summaryVerificationEvidence: [
        { gate: "build", exitCode: 7, evidenceRef },
      ],
    } as any;
    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );
    expect(screen.getByText("Task Failed")).toBeTruthy();
    expect(screen.getByText(/— FAILED/)).toBeTruthy();
    expect(
      screen.getByText(/❌ Build command: observed exit code 7/),
    ).toBeTruthy();
    expect(screen.queryByText("Task Completed")).toBeNull();
    expect(document.body.textContent).not.toContain("Production-ready: Yes");
  });

  it.each(["say", "ask"])(
    "keeps a blocked legacy completion report blocked in a %s row and does not attribute shared files",
    (type) => {
      const message = {
        type,
        [type]: "completion_result",
        ts: Date.now(),
        text: "# Tool Usage Reliability — Blocked\n\nNo files changed or tests run. This session has no callable filesystem, terminal, browser, or worker tools.\n\nProduction-ready: No — implementation and verification are blocked.",
        summaryTitle: "Fix all tool usage issues and failures",
        summaryMarkdown:
          "# Tool Usage Reliability — COMPLETE\n\n## Executive Summary\n- **Status:** ✅ SHIPPED\n\n## Quality Gates\n- ✅ Tests passing\n\n## Ship Status\n**Production-ready:** Yes",
        changesSummary: {
          totalFiles: 1,
          totalInsertions: 4,
          totalDeletions: 0,
          files: [
            {
              relativePath: "ChatRow.graymatter.ts",
              absolutePath: "/workspace/ChatRow.graymatter.ts",
              insertions: 4,
              deletions: 0,
              status: "modified",
            },
          ],
        },
      } as any;
      render(
        <ProviderAny>
          <ChatRowContent
            message={message}
            isExpanded={true}
            onToggleExpand={() => {}}
            lastModifiedMessage={message}
            isLast={true}
            onHeightChange={() => {}}
          />
        </ProviderAny>,
      );
      expect(screen.getByText("Task Blocked")).toBeTruthy();
      expect(screen.getByText(/— BLOCKED/)).toBeTruthy();
      expect(screen.getAllByText(/task attribution unverified/)).toHaveLength(
        3,
      );
      expect(
        screen.getByText(/Tests: no runtime verification recorded/),
      ).toBeTruthy();
      expect(screen.queryByText("Task Completed")).toBeNull();
      expect(screen.queryByText(/✅ SHIPPED/)).toBeNull();
      expect(screen.queryByText(/✅ Tests passing/)).toBeNull();
      expect(document.body.textContent).not.toContain("Production-ready: Yes");
      expect(screen.queryByText(/Files created\/modified/)).toBeNull();
    },
  );
});

describe("ChatRow Content - command and GrayMatter UX", () => {
  it("renders command rows as compact command previews without the old ValorIDE title", () => {
    const message = {
      type: "ask",
      ask: "command",
      ts: Date.now(),
      text: "npm test -- --runInBandREQ_APP",
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByRole("button", {
        name: "Executing command: npm test -- --runInBand",
      }),
    ).toBeTruthy();
    expect(screen.queryByText("Executing Command:")).toBeNull();
    expect(screen.getByText("npm test -- --runInBand")).toBeTruthy();
    expect(screen.queryByText(/ValorIDE executing command/i)).toBeNull();
  });

  it("renders GrayMatter context access with a green memory status", () => {
    const message = {
      type: "say",
      say: "graymatter_context",
      ts: Date.now(),
      text: JSON.stringify({
        citations: 2,
        message: "GrayMatter injected 2 remembered context entries.",
        status: "ready",
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.getByText(/GrayMatter memory checked/)).toBeTruthy();
    expect(
      screen.getByText(/GrayMatter injected 2 remembered context entries/),
    ).toBeTruthy();
    expect(screen.getByText("ready")).toBeTruthy();
  });

  it("only shows the output label and content while the command is expanded", async () => {
    const message = {
      type: "say",
      say: "command",
      ts: Date.now(),
      text: "npm test\nOutput:\nPASS src/core/task/index.test.ts",
    } as any;

    const CommandRow = () => {
      const [isExpanded, setIsExpanded] = React.useState(false);
      return (
        <ChatRowContent
          message={message}
          isExpanded={isExpanded}
          onToggleExpand={() => setIsExpanded((expanded) => !expanded)}
          lastModifiedMessage={{
            type: "say",
            say: "text",
            text: "done",
            ts: Date.now(),
          }}
          isLast={false}
          onHeightChange={() => {}}
        />
      );
    };
    const user = userEvent.setup();
    render(
      <ProviderAny>
        <CommandRow />
      </ProviderAny>,
    );

    const command = screen.getByRole("button", { name: "Command: npm test" });
    expect(command).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Output:")).not.toBeInTheDocument();
    expect(
      screen.queryByText("PASS src/core/task/index.test.ts"),
    ).not.toBeInTheDocument();

    await user.click(command);
    expect(command).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Output:")).toBeVisible();
    expect(screen.getByText("PASS src/core/task/index.test.ts")).toBeVisible();

    await user.keyboard("{Enter}");
    expect(command).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Output:")).not.toBeInTheDocument();
    expect(
      screen.queryByText("PASS src/core/task/index.test.ts"),
    ).not.toBeInTheDocument();
  });

  it("shows the full command output when expanded", () => {
    const message = {
      type: "say",
      say: "command",
      ts: Date.now(),
      text: 'curl -sL https://valkyrlabs.com\nOutput:\n<!doctype html>\n<html lang="en">',
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={{
            type: "say",
            say: "text",
            text: "done",
            ts: Date.now(),
          }}
          isLast={false}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.getByText("Output:")).toBeTruthy();
    expect(screen.getByText(/<!doctype html>/)).toBeTruthy();
    expect(screen.getByText(/<html lang="en">/)).toBeTruthy();
  });

  it("marks silent completed commands as completed with no output", () => {
    const message = {
      type: "say",
      say: "command",
      ts: Date.now(),
      text: "git status --short",
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={{
            type: "say",
            say: "text",
            text: "done",
            ts: Date.now(),
          }}
          isLast={false}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.queryByText("Command completed with no output.")).toBeNull();
    expect(screen.queryByText("No output yet")).toBeNull();
  });
});

describe("ChatRow Content - follow-up questions", () => {
  it("renders Sage-style selectable option cards from question aliases", () => {
    const sendMessageFromChatRow = vi.fn();
    const message = {
      type: "ask",
      ask: "followup",
      ts: Date.now(),
      text: JSON.stringify({
        message: "Choose how ValorIDE should continue.",
        choices: [
          {
            command: "/new secure-intake",
            label: "Generate Secure Intake",
            description: "Create the app bundle and hand it to ValorIDE.",
            value: "Generate Secure Intake",
          },
        ],
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
          sendMessageFromChatRow={sendMessageFromChatRow}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByText("Choose how ValorIDE should continue."),
    ).toBeTruthy();
    expect(screen.getByText("/new secure-intake")).toBeTruthy();
    expect(screen.getByText("Generate Secure Intake")).toBeTruthy();

    fireEvent.click(screen.getByText("Generate Secure Intake"));

    expect(sendMessageFromChatRow).toHaveBeenCalledWith(
      "Generate Secure Intake",
      [],
    );
  });

  it("does not render a question shell when follow-up text is blank", () => {
    const message = {
      type: "ask",
      ask: "followup",
      ts: Date.now(),
      text: "   \n\t",
    } as any;

    const { container } = render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.queryByText("ValorIDE has a question:")).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("renders option-only follow-ups as answerable prompts", () => {
    const message = {
      type: "ask",
      ask: "followup",
      ts: Date.now(),
      text: JSON.stringify({ options: ["Continue", "Stop"] }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.getByText("ValorIDE has a question:")).toBeTruthy();
    expect(screen.getByText("Select an option to continue.")).toBeTruthy();
    expect(screen.getByText("Continue")).toBeTruthy();
    expect(screen.getByText("Stop")).toBeTruthy();
  });
});

describe("ChatRow Content - precision search & replace summary", () => {
  const psrTool = {
    tool: "precisionSearchAndReplace",
    path: "src/components/Foo.tsx",
    content: JSON.stringify({
      edits: [
        {
          kind: "contextual",
          find: "console.log(old)",
          replace: "console.log(next)",
        },
        {
          kind: "ts-ast",
          intent: "renameProperty",
          from: "oldProp",
          to: "newProp",
        },
      ],
      options: { makeBackup: true },
    }),
  };

  it("keeps one Edited card with a bare filename and expandable edit details", async () => {
    const message = {
      type: "say",
      say: "tool",
      ts: Date.now(),
      text: JSON.stringify(psrTool),
    } as any;

    const PrecisionEditRow = () => {
      const [expanded, setExpanded] = React.useState(false);
      return (
        <ChatRowContent
          message={message}
          isExpanded={expanded}
          onToggleExpand={() => setExpanded((value) => !value)}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      );
    };
    const user = userEvent.setup();
    render(
      <ProviderAny>
        <PrecisionEditRow />
      </ProviderAny>,
    );

    const card = screen.getByRole("button", {
      name: /^Edited src\/components\/Foo\.tsx/,
    });
    expect(screen.getAllByRole("button")).toEqual([card]);
    expect(screen.queryByText(/ValorIDE ran precision search/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("src/components/Foo.tsx")).toHaveLength(1);
    expect(within(card).queryByText(/^File:/)).not.toBeInTheDocument();
    expect(
      within(card).getByText("Edited").previousElementSibling?.querySelector("svg"),
    ).toBeInTheDocument();
    expect(card).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/"makeBackup": true/)).not.toBeInTheDocument();

    await user.click(card);
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("button")).toEqual([card]);
    expect(
      screen.getByText('contextual: "console.log(old)" -> "console.log(next)"'),
    ).toBeVisible();
    expect(
      screen.getByText('ts-ast renameProperty: "oldProp" -> "newProp"'),
    ).toBeVisible();
    expect(screen.getByText(/"makeBackup": true/)).toBeVisible();

    await user.keyboard("{Enter}");
    expect(card).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/"makeBackup": true/)).not.toBeInTheDocument();
  });

  it.each([
    ["Dry run", { options: { dryRun: true } }],
    ["Edited", { result: { status: "Completed" } }],
    ["Failed", { result: { success: false } }],
  ])("shows the %s pill for the reported edit state", (label, content) => {
    const message = {
      type: "say",
      say: "tool",
      ts: Date.now(),
      text: JSON.stringify({ ...psrTool, content: JSON.stringify(content) }),
    } as const;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(within(screen.getByRole("button")).getByText(label)).toBeVisible();
  });

  it("preserves the pending approval prompt and outside-workspace warning", () => {
    const message = {
      type: "ask",
      ask: "tool",
      ts: Date.now(),
      text: JSON.stringify({
        ...psrTool,
        operationIsLocatedInWorkspace: false,
      }),
    } as const;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByText("ValorIDE wants to run precision search & replace on this file:"),
    ).toBeVisible();
    const card = screen.getByRole("button", { name: /Pending approval/ });
    expect(
      within(card).getByTitle("This file is outside of your workspace"),
    ).toBeInTheDocument();
  });
});

describe("ChatRow Content - command header", () => {
  it("renders the command inline with its icon and keeps keyboard expansion", () => {
    const message = {
      type: "say",
      say: "command",
      ts: Date.now(),
      text: "ls -la",
    } as any;

    const onToggleExpand = vi.fn();
    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={onToggleExpand}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    const commandButton = screen.getByRole("button", {
      name: "Executing command: ls -la",
    });
    expect(screen.queryByText("Executing Command:")).toBeNull();
    expect(screen.getByText("ls -la")).toBeTruthy();
    expect(screen.queryByText("ValorIDE executing command:")).toBeNull();
    fireEvent.keyDown(commandButton, { key: "Enter" });
    expect(onToggleExpand).toHaveBeenCalledOnce();
  });
});

describe("ChatRow Content - inline file actions", () => {
  it.each([
    ["newFileCreated", "Create file", "runtime/sample-data.json"],
    ["editedExistingFile", "Edit file", "runtime/populate_sample_data.py"],
  ])(
    "keeps %s inline with the filename and preserves expansion",
    async (tool, label, path) => {
      const message = {
        type: "say",
        say: "tool",
        ts: Date.now(),
        text: JSON.stringify({
          tool,
          path,
          content: "sample_file_contents",
          operationIsLocatedInWorkspace: false,
        }),
      } as any;
      const FileRow = () => {
        const [isExpanded, setExpanded] = React.useState(false);
        return (
          <ProviderAny>
            <ChatRowContent
              message={message}
              isExpanded={isExpanded}
              onToggleExpand={() => setExpanded((expanded) => !expanded)}
              lastModifiedMessage={message}
              isLast={true}
              onHeightChange={() => {}}
            />
          </ProviderAny>
        );
      };
      const { container } = render(<FileRow />);
      const fileButton = screen.getByRole("button", {
        name: `${label} ${path}`,
      });

      expect(fileButton).toHaveTextContent(path);
      expect(within(fileButton).getByTitle(label)).toBeTruthy();
      expect(
        within(fileButton).getByTitle("This file is outside of your workspace"),
      ).toBeTruthy();
      expect(
        screen.queryByText(/ValorIDE (editing|creating a new file):/),
      ).toBeNull();
      expect(fileButton).toHaveAttribute("aria-expanded", "false");
      expect(container.querySelector("code")).toBeNull();

      fireEvent.click(fileButton);
      expect(fileButton).toHaveAttribute("aria-expanded", "true");
      await waitFor(() =>
        expect(container.querySelector("code")).toHaveTextContent(
          "sample_file_contents",
        ),
      );

      fireEvent.keyDown(fileButton, { key: " " });
      expect(fileButton).toHaveAttribute("aria-expanded", "false");
      expect(container.querySelector("code")).toBeNull();
    },
  );
});

describe("ChatRow Content - api request spinner handling", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps request usage details accessible from the compact icon row", () => {
    const message = {
      type: "say",
      say: "api_req_started",
      ts: Date.now(),
      text: JSON.stringify({
        request: "POST /v1/chat",
        tokensIn: 42,
        tokensOut: 18,
      }),
    } as any;
    const RequestRow = () => {
      const [isExpanded, setExpanded] = React.useState(false);
      return (
        <ProviderAny>
          <ChatRowContent
            message={message}
            isExpanded={isExpanded}
            onToggleExpand={() => setExpanded((expanded) => !expanded)}
            lastModifiedMessage={message}
            isLast={true}
            onHeightChange={() => {}}
          />
        </ProviderAny>
      );
    };
    render(<RequestRow />);
    const requestButton = screen.getByRole("button", {
      name: "API request details",
    });
    expect(requestButton).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/In: 42 tokens/)).toBeNull();

    fireEvent.keyDown(requestButton, { key: " " });
    expect(requestButton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/In: 42 tokens/)).toBeTruthy();
    expect(screen.getByText(/Out: 18 tokens/)).toBeTruthy();
  });

  it("clears the API request spinner when usage details are present even without cost", () => {
    const apiRequestMessage = {
      type: "say",
      say: "api_req_started",
      ts: Date.now(),
      text: JSON.stringify({
        request: "POST /v1/chat",
        tokensIn: 42,
        tokensOut: 18,
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={apiRequestMessage}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={apiRequestMessage}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByRole("img", { name: "API request complete" }),
    ).toBeTruthy();
    expect(screen.queryByText("API Request")).toBeNull();
    expect(screen.queryByText("API Request...")).toBeNull();
    expect(screen.queryByLabelText("progress-indicator")).toBeNull();
  });

  it("clears the spinner when usage values are provided as numeric strings", () => {
    const apiRequestMessage = {
      type: "say",
      say: "api_req_started",
      ts: Date.now(),
      text: JSON.stringify({
        request: "POST /v1/chat",
        tokensIn: "0",
        tokensOut: "12",
        cacheReads: "3",
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={apiRequestMessage}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={apiRequestMessage}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByRole("img", { name: "API request complete" }),
    ).toBeTruthy();
    expect(screen.queryByText("API Request")).toBeNull();
    expect(screen.queryByText("API Request...")).toBeNull();
  });

  it("shows clearly labeled estimates when a local provider omits usage", () => {
    const apiRequestMessage = {
      type: "say",
      say: "api_req_started",
      ts: Date.now(),
      text: JSON.stringify({
        contextInputBudget: 13762,
        contextMode: "compact",
        conversationTokensEstimated: 1234,
        estimatedTokensIn: 2345,
        estimatedTokensOut: 456,
        request: "POST /v1/chat",
        systemPromptTokensEstimated: 1111,
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={apiRequestMessage}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={apiRequestMessage}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(screen.getByText(/In:\s*≈2,345 tokens/)).toBeTruthy();
    expect(screen.getByText(/Out:\s*≈456 tokens/)).toBeTruthy();
    expect(screen.getByText(/Context: compact/)).toBeTruthy();
  });

  it("clears the spinner once task completion is shown even without usage details", () => {
    const apiRequestMessage = {
      type: "say",
      say: "api_req_started",
      ts: Date.now(),
      text: JSON.stringify({
        request: "POST /v1/chat",
      }),
    } as any;

    const completionMessage = {
      type: "ask",
      ask: "completion_result",
      ts: Date.now() + 1,
      text: "",
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={apiRequestMessage}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={completionMessage}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByRole("img", { name: "API request complete" }),
    ).toBeTruthy();
    expect(screen.queryByText("API Request")).toBeNull();
    expect(screen.queryByText("API Request...")).toBeNull();
    expect(screen.queryByLabelText("progress-indicator")).toBeNull();
  });

  it("times out a lingering API request spinner and shows a failure state", () => {
    vi.useFakeTimers();

    const apiRequestMessage = {
      type: "say",
      say: "api_req_started",
      ts: Date.now(),
      text: JSON.stringify({
        request: "POST /v1/chat",
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={apiRequestMessage}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={apiRequestMessage}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    expect(
      screen.getByRole("img", { name: "API request in progress" }),
    ).toBeTruthy();
    expect(screen.queryByText("API Request...")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(API_REQUEST_TIMEOUT_MS);
    });

    expect(
      screen.getByRole("img", { name: "API request failed" }),
    ).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText(/timed out/i)).toBeTruthy();
  });
});

describe("ChatRow Content - reasoning severity indicator", () => {
  it("labels the gateway's activity as status, not the model's reasoning or answer", () => {
    const message = { type:"say",say:"provider_status",ts:101,text:"Reviewing authorized evidence",partial:true } as any;
    render(<ProviderAny><ChatRowContent message={message} isExpanded={false} onToggleExpand={()=>{}}
      lastModifiedMessage={message} isLast={true} onHeightChange={()=>{}}/></ProviderAny>);
    expect(screen.getByRole("status").textContent).toBe("Provider status · Reviewing authorized evidence");
    expect(screen.queryByTestId("reasoning-icon")).toBeNull();
  });
  it("streams reasoning beside its brain icon without headers and keeps keyboard collapse", async () => {
    const user = userEvent.setup();
    const ReasoningRow = ({
      text,
      partial,
    }: {
      text: string;
      partial: boolean;
    }) => {
      const [isExpanded, setExpanded] = React.useState(true);
      const message = {
        type: "say",
        say: "reasoning",
        ts: 1,
        text,
        partial,
      } as any;
      return (
        <ProviderAny>
          <ChatRowContent
            message={message}
            isExpanded={isExpanded}
            onToggleExpand={() => setExpanded((expanded) => !expanded)}
            lastModifiedMessage={message}
            isLast={true}
            onHeightChange={() => {}}
          />
        </ProviderAny>
      );
    };
    const { rerender } = render(
      <ReasoningRow text="Inspecting the app" partial />,
    );
    const brain = screen.getByTestId("reasoning-icon");
    expect(
      within(brain.parentElement!).getByText("Inspecting the app"),
    ).toBeTruthy();
    expect(
      screen.queryByText(/^(Thoughts|Thinking\.\.\.|Collapse|Tap to expand)$/),
    ).toBeNull();
    const toggle = screen.getByRole("button", { name: "Collapse reasoning" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(screen.getByText("Inspecting the app"));
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    rerender(
      <ReasoningRow text={"Inspecting the app\nPreparing changes"} partial />,
    );
    expect(screen.getByText(/Preparing changes/)).toHaveTextContent(
      "Inspecting the app Preparing changes",
    );

    toggle.focus();
    await user.keyboard("{Enter}");
    expect(
      screen.getByRole("button", { name: "Expand reasoning" }),
    ).toHaveAttribute("aria-expanded", "false");
    await user.keyboard(" ");
    expect(
      screen.getByRole("button", { name: "Collapse reasoning" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("shows warning color when reasoning is partial (low confidence)", () => {
    const message = {
      type: "say",
      say: "reasoning",
      ts: Date.now(),
      text: "Working on it",
      partial: true,
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    const icon = screen.getByTestId("reasoning-icon");
    expect(icon).toHaveAttribute(
      "color",
      "var(--vscode-notificationsWarningIcon-foreground, var(--vscode-charts-yellow))",
    );
  });

  it("shows warning color when task confidence is degraded even without partial content", () => {
    const message = {
      type: "say",
      say: "reasoning",
      ts: Date.now(),
      text: "Here is the plan",
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
          taskConfidence="warning"
        />
      </ProviderAny>,
    );

    const icon = screen.getByTestId("reasoning-icon");
    expect(icon).toHaveAttribute(
      "color",
      "var(--vscode-notificationsWarningIcon-foreground, var(--vscode-charts-yellow))",
    );
  });
});

describe("ChatRow Content - GrayMatter recovery", () => {
  const renderGrayMatterResult = (payload: Record<string, unknown>) => {
    const message = {
      type: "say",
      say: "graymatter_context",
      ts: Date.now(),
      text: JSON.stringify(payload),
    } as any;
    return render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );
  };

  it("renders a normal empty result without attention, retry, or account recovery", () => {
    renderGrayMatterResult({
      status: "empty",
      policyState: "allowed",
      citations: 0,
      recovery: {
        message: "Sign in and retry",
        actions: [{ id: "open_login", label: "Sign in to ValkyrAI" }],
      },
    });
    expect(screen.getByText("GrayMatter memory checked")).toBeInTheDocument();
    expect(screen.getByText("no relevant memories")).toBeInTheDocument();
    expect(screen.queryByText(/needs attention|unavailable|retry/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Sign in/i })).toBeNull();
  });

  it.each([
    "retry_required",
    "clarification_required",
    "conflicting",
    "partial",
    "stale",
  ])(
    "renders connected %s memory as unused without an access warning",
    (policyState) => {
      renderGrayMatterResult({
        status: "unavailable",
        policyState,
        citations: 0,
        message:
          "GrayMatter is connected, but the retrieved memory was too uncertain for this task. Refine the request and retry. No memory was added.",
        recovery: {
          actions: [{ id: "open_account", label: "Open ValorIDE account" }],
        },
      });
      expect(screen.getByText("GrayMatter memory checked")).toBeInTheDocument();
      expect(screen.getByText("no context used")).toBeInTheDocument();
      expect(screen.getByText(/GrayMatter is connected/)).toBeInTheDocument();
      expect(
        screen.queryByText(/needs attention|unavailable|retry/i),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: /account/i })).toBeNull();
    },
  );

  it("keeps a transport error and its recovery visible", () => {
    renderGrayMatterResult({
      status: "unavailable",
      message: "GrayMatter did not respond. Check the selected backend.",
    });
    expect(screen.getByText("GrayMatter needs attention")).toBeInTheDocument();
    expect(screen.getByText("unavailable")).toBeInTheDocument();
    expect(screen.getByText(/Check the selected backend/)).toBeInTheDocument();
  });

  it("shows an unverified receipt as a real memory-check failure", () => {
    renderGrayMatterResult({
      status: "unavailable",
      policyState: "unavailable",
      message: "GrayMatter's memory receipt could not be verified.",
    });
    expect(
      screen.getByText("GrayMatter memory check failed"),
    ).toBeInTheDocument();
    expect(screen.getByText("receipt not verified")).toBeInTheDocument();
    expect(screen.queryByText("no relevant memories")).toBeNull();
  });

  it("shows pending discovery without claiming a connection error", () => {
    renderGrayMatterResult({ status: "checking" });
    expect(
      screen.getByText("GrayMatter checking connection"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/needs attention|unavailable/)).toBeNull();
  });

  it("shows new-account workspace setup as normal progress without recovery prompts", () => {
    renderGrayMatterResult({ status: "provisioning" });
    expect(screen.getByText("GrayMatter workspace setup")).toBeInTheDocument();
    expect(screen.getByText("in progress")).toBeInTheDocument();
    expect(screen.getByText(/You can keep chatting/)).toBeInTheDocument();
    expect(screen.queryByText(/needs attention|access denied/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /sign in|credits/i })).toBeNull();
  });

  it("warns about verified setup failures without suggesting another sign-in", () => {
    renderGrayMatterResult({ status: "provisioning_failed" });
    expect(screen.getByText("GrayMatter needs attention")).toBeInTheDocument();
    expect(screen.getByText("setup failed")).toBeInTheDocument();
    expect(screen.getByText(/Contact your workspace administrator/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sign in|credits/i })).toBeNull();
  });

  it("renders the borderless GrayMatter row collapsed by default", () => {
    const onToggleExpand = vi.fn();
    const message = {
      type: "say",
      say: "graymatter_context",
      ts: Date.now(),
      text: JSON.stringify({
        message: "GrayMatter injected 3 remembered context entries.",
        status: "ready",
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={false}
          onToggleExpand={onToggleExpand}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    const header = screen.getByRole("button", {
      name: /GrayMatter memory checked/i,
    });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(header.parentElement).toHaveStyle({ border: "none" });
    expect(
      screen.queryByText("GrayMatter injected 3 remembered context entries."),
    ).not.toBeInTheDocument();

    fireEvent.click(header);
    expect(onToggleExpand).toHaveBeenCalledTimes(1);
  });

  it("shows a sign-in action when GrayMatter is unauthenticated without recovery actions", async () => {
    const { vscode } = await import("@thorapi/utils/vscode");
    vi.mocked(vscode.postMessage).mockClear();
    const message = {
      type: "say",
      say: "graymatter_context",
      ts: Date.now(),
      text: JSON.stringify({
        message:
          "GrayMatter memory context needs an active ValkyrAI session token before it can query memory.",
        status: "unauthenticated",
      }),
    } as any;

    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );

    const button = screen.getByRole("button", { name: "Sign in to ValkyrAI" });
    fireEvent.click(button);

    expect(vscode.postMessage).toHaveBeenCalledWith({
      type: "showAccountViewClicked",
      accountTab: "login",
    });
  });
});

describe("MCP uncertain outcome rendering", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shows the terminal recovery guidance in the existing response row", async () => {
    vi.stubGlobal("localStorage", { getItem: () => "plain", setItem: vi.fn() });
    const message = {
      ts: 1,
      type: "say",
      say: "mcp_server_response",
      text: "Outcome unknown\n\nInspect the server's state. Do not repeat the action automatically.",
    } as any;
    render(
      <ProviderAny>
        <ChatRowContent
          message={message}
          isExpanded={true}
          onToggleExpand={() => {}}
          lastModifiedMessage={message}
          isLast={true}
          onHeightChange={() => {}}
        />
      </ProviderAny>,
    );
    expect(await screen.findByText(/Outcome unknown/)).toBeTruthy();
    expect(screen.getByText(/Do not repeat/)).toBeTruthy();
    expect(screen.queryByText("Completed")).toBeNull();
  });
});
