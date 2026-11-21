const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

test("shared history types compile with the webview's ES5 configuration", () => {
  const root = path.resolve(__dirname, "..");
  const configPath = path.join(root, "webview-ui/tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  assert.equal(config.error, undefined);
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    path.dirname(configPath),
  );
  assert.deepEqual(parsed.errors, []);
  const program = ts.createProgram(
    [path.join(root, "src/shared/HistoryItem.ts")],
    { ...parsed.options, incremental: false },
  );
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => root,
      getNewLine: () => "\n",
    }),
  );
  const hostContract = program.getSourceFiles().find((file) =>
    file.fileName.replace(/\\/g, "/").endsWith("/specialists/specialistContract.ts"),
  );
  assert.equal(hostContract, undefined, "History types must not pull host specialist validation into the webview");
});