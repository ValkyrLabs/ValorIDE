import type { ComponentProps } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HistoryItem } from "@shared/HistoryItem";
import WelcomeScreen from "../WelcomeScreen";

const { extensionState, postMessage } = vi.hoisted(() => ({
  extensionState: { taskHistory: [] as HistoryItem[] },
  postMessage: vi.fn(),
}));

vi.mock("@thorapi/context/ExtensionStateContext", () => ({
  useExtensionState: () => extensionState,
}));
vi.mock("@thorapi/utils/vscode", () => ({ vscode: { postMessage } }));
vi.mock("@thorapi/components/common/TelemetryBanner", () => ({
  default: () => null,
}));
vi.mock("@thorapi/components/chat/Announcement", () => ({
  default: () => null,
}));
vi.mock("@thorapi/components/chat/AutoApproveMenu", () => ({
  default: () => null,
}));
vi.unmock("@valkyr/component-library/CoolButton");
vi.mock("@vscode/webview-ui-toolkit/react", () => ({
  VSCodeLink: (props: ComponentProps<"a">) => <a {...props} />,
  VSCodeButton: (props: ComponentProps<"button">) => <button {...props} />,
}));
vi.mock("react-bootstrap", () => {
  const Div = (props: ComponentProps<"div">) => <div {...props} />;
  return { Card: Object.assign(Div, { Header: Div, Body: Div }) };
});

const renderWelcome = (showHistoryView = vi.fn()) =>
  render(
    <WelcomeScreen
      version="test"
      telemetrySetting="disabled"
      showAnnouncement={false}
      hideAnnouncement={() => {}}
      taskHistory={extensionState.taskHistory}
      showHistoryView={showHistoryView}
    />,
  );

describe("Chat welcome", () => {
  beforeEach(() => {
    extensionState.taskHistory = [];
    postMessage.mockReset();
  });

  it("restores the linked Valkyr Labs logo using the bundled artwork", () => {
    renderWelcome();
    const logo = screen.getByRole("img", { name: "Valkyr Labs" });
    expect(screen.getByRole("link", { name: "Valkyr Labs" })).toContainElement(
      logo,
    );
    expect(logo).toHaveAttribute(
      "src",
      expect.stringMatching(/VALKYR_LABS_INC_LOGO\.png$/),
    );
    expect(
      new URL(logo.getAttribute("src")!, window.location.href).origin,
    ).toBe(window.location.origin);
    expect(
      screen.getByRole("heading", { name: "What are we building?" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("heading", { name: "Chat History" }),
    ).not.toBeInTheDocument();
  });

  it("labels the history cards with a level-two heading and preserves their actions", () => {
    extensionState.taskHistory = [
      {
        id: "history-1",
        ts: Date.now(),
        task: "Review the sidebar",
        tokensIn: 4,
        tokensOut: 8,
        totalCost: 0,
      },
    ];
    const showHistoryView = vi.fn();
    renderWelcome(showHistoryView);

    const history = within(
      screen.getByRole("region", { name: "Chat History" }),
    );
    const heading = history.getByRole("heading", {
      name: "Chat History",
      level: 2,
    });
    const card = history.getByText("Review the sidebar");
    expect(
      heading.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(card);
    expect(postMessage).toHaveBeenCalledWith({
      type: "showTaskWithId",
      text: "history-1",
    });
    fireEvent.click(history.getByRole("button", { name: /view all history/i }));
    expect(showHistoryView).toHaveBeenCalledOnce();
  });
});
