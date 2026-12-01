import * as vscode from "vscode";
import type { Controller } from "@core/controller";
import { installedSpecialistCatalog } from "./SpecialistCatalog";
import { hostedExpertSkills } from "./HostedExpertSkills";
import { registerSpecialists } from "./registerSpecialists";

jest.mock("vscode", () => ({
  workspace: {
    isTrusted: true,
    workspaceFolders: [
      { uri: { scheme: "file", toString: () => "file:///workspace" } },
    ],
  },
  window: {
    showQuickPick: jest.fn(),
    showInputBox: jest.fn(),
    withProgress: jest.fn(),
    showErrorMessage: jest.fn(),
  },
  commands: { registerCommand: jest.fn(() => ({ dispose() {} })) },
  ProgressLocation: { Notification: 15 },
}));
jest.mock("./SpecialistCatalog", () => ({
  ...jest.requireActual("./SpecialistCatalog"),
  installedSpecialistCatalog: jest.fn(),
}));
jest.mock("./HostedExpertSkills", () => ({ hostedExpertSkills: jest.fn() }));

const id = "sample-expert";
const profile = {
  binding: { id, digest: `sha256:${"a".repeat(64)}` },
  systemPrompt: "Methodology",
};

function fixture(installed: boolean) {
  const local = {
    list: jest.fn(async () =>
      installed ? [{ id, description: "Local skill", source: "ValorIDE" }] : [],
    ),
    load: jest.fn(async () => profile),
  };
  const hosted = {
    list: jest.fn(async () => [{ id, name: "Sample Expert" }]),
    open: jest.fn(async () => profile),
  };
  const controller = {
    initTask: jest.fn(),
    postMessageToWebview: jest.fn(),
    postStateToWebview: jest.fn(),
  };
  (installedSpecialistCatalog as jest.Mock).mockReturnValue(local);
  (hostedExpertSkills as jest.Mock).mockReturnValue(hosted);
  (vscode.window.showQuickPick as jest.Mock).mockImplementation(
    async (choices) => choices[0],
  );
  (vscode.window.showInputBox as jest.Mock).mockResolvedValue(
    "Build a responsive prototype",
  );
  (vscode.window.withProgress as jest.Mock).mockImplementation(
    async (_options, run) => run(),
  );
  registerSpecialists(
    { subscriptions: [] } as unknown as vscode.ExtensionContext,
    () => controller as unknown as Controller,
  );
  const [, start] = (
    vscode.commands.registerCommand as jest.Mock
  ).mock.calls.at(-1)!;
  return { start, local, hosted, controller };
}

beforeEach(() => jest.clearAllMocks());

test("choosing an expert without a local skill automatically downloads it before the brief", async () => {
  const { start, local, hosted, controller } = fixture(false);
  await start();
  expect(hosted.open).toHaveBeenCalledWith(id);
  expect(hosted.open.mock.invocationCallOrder[0]).toBeLessThan(
    (vscode.window.showInputBox as jest.Mock).mock.invocationCallOrder[0],
  );
  expect(local.load).not.toHaveBeenCalled();
  expect(controller.initTask).toHaveBeenCalledWith(
    "Build a responsive prototype",
    undefined,
    undefined,
    undefined,
    undefined,
    profile,
  );
});

test("choosing an existing local skill never downloads over that skill", async () => {
  const { start, local, hosted } = fixture(true);
  await start();
  expect(local.load).toHaveBeenCalledTimes(1);
  expect(hosted.open).not.toHaveBeenCalled();
});
