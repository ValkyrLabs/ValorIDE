import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createElement, type HTMLAttributes } from "react";
import HistoryPreview from "./HistoryPreview";

const postMessage = vi.fn();
vi.mock("react-bootstrap", () => {
  const Card = (props: HTMLAttributes<HTMLDivElement>) => createElement("div", props);
  Card.Header = (props: HTMLAttributes<HTMLDivElement>) => createElement("div", props);
  Card.Body = (props: HTMLAttributes<HTMLDivElement>) => createElement("div", props);
  return { Card };
});
vi.mock("@thorapi/utils/vscode", () => ({
  vscode: { postMessage: (...args: unknown[]) => postMessage(...args) },
}));
vi.mock("@thorapi/context/ExtensionStateContext", () => ({
  useExtensionState: () => ({
    taskHistory: [{ id: "task-1", ts: 1, task: "A previous task" }],
  }),
}));

describe("HistoryPreview", () => {
  it("opens a history card by keyboard and pointer", () => {
    render(<HistoryPreview showHistoryView={() => {}} />);
    const card = screen.getByRole("button", { name: "Open task: A previous task" });
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.click(card);
    expect(postMessage).toHaveBeenCalledTimes(3);
    expect(postMessage).toHaveBeenCalledWith({ type: "showTaskWithId", text: "task-1" });
  });
});
