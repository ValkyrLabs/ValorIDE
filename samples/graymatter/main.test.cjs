const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { JSDOM } = require("jsdom");

function setup({ reduced = false, canvas = true } = {}) {
  const dom = new JSDOM(readFileSync(`${__dirname}/index.html`, "utf8"), {
    runScripts: "outside-only",
    url: "http://localhost/",
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const callbacks = new Map();
  let id = 0;
  let motionChange;
  let intersection;
  let disconnected = 0;
  const gradient = { addColorStop() {} };
  const context = new Proxy({}, {
    get: (_, name) => name === "createRadialGradient" ? () => gradient : () => {},
    set: () => true,
  });
  window.HTMLCanvasElement.prototype.getContext = () => canvas ? context : null;
  window.matchMedia = () => ({
    matches: reduced,
    addEventListener: (_, callback) => { motionChange = callback; },
    removeEventListener() {},
  });
  window.ResizeObserver = class {
    observe() {}
    disconnect() { disconnected++; }
  };
  window.IntersectionObserver = class {
    constructor(callback) { intersection = callback; }
    observe() {}
    disconnect() { disconnected++; }
  };
  window.requestAnimationFrame = (callback) => { callbacks.set(++id, callback); return id; };
  window.cancelAnimationFrame = (key) => callbacks.delete(key);
  window.document.getElementById("memory-visual").getBoundingClientRect = () => ({
    width: 600, height: 600, left: 0, top: 0,
  });
  window.eval(readFileSync(`${__dirname}/main.js`, "utf8"));
  return { window, callbacks, motionChange,
    intersect: (isIntersecting) => intersection([{ isIntersecting }]),
    disconnected: () => disconnected,
    close: () => window.close() };
}

test("all memory scopes update example content and exclusive pressed state", () => {
  const app = setup();
  for (const scope of ["organization", "user", "project"]) {
    const button = app.window.document.querySelector(`[data-scope="${scope}"]`);
    button.click();
    assert.equal(button.getAttribute("aria-pressed"), "true");
    assert.equal(app.window.document.querySelectorAll('[data-scope][aria-pressed="true"]').length, 1);
    assert.ok(app.window.document.getElementById("demo-answer").textContent.length > 50);
    assert.match(app.window.document.getElementById("demo-scope").textContent, /EXAMPLE/);
  }
  for (const link of app.window.document.querySelectorAll("[data-demo-link]")) {
    link.click();
    assert.equal(app.window.document.querySelector(`[data-scope="${link.dataset.demoLink}"]`).getAttribute("aria-pressed"), "true");
  }
  app.close();
});

test("pause, viewport visibility, and back-navigation use one animation owner", () => {
  const app = setup();
  const button = app.window.document.getElementById("motion-toggle");
  assert.equal(app.callbacks.size, 1);
  button.click();
  assert.equal(app.callbacks.size, 0);
  assert.equal(button.getAttribute("aria-label"), "Play 3D animation");
  button.click();
  assert.equal(app.callbacks.size, 1);
  app.intersect(false);
  assert.equal(app.callbacks.size, 0);
  app.intersect(true);
  assert.equal(app.callbacks.size, 1);
  const hide = new app.window.Event("pagehide");
  Object.defineProperty(hide, "persisted", { value: true });
  app.window.dispatchEvent(hide);
  assert.equal(app.callbacks.size, 0);
  app.window.dispatchEvent(new app.window.Event("pageshow"));
  assert.equal(app.callbacks.size, 1);
  app.window.dispatchEvent(new app.window.Event("pagehide"));
  assert.equal(app.callbacks.size, 0);
  assert.equal(app.disconnected(), 2);
  app.close();
});

test("reduced motion starts static and only plays on explicit request", () => {
  const app = setup({ reduced: true });
  assert.equal(app.callbacks.size, 0);
  const button = app.window.document.getElementById("motion-toggle");
  assert.equal(button.getAttribute("aria-pressed"), "true");
  button.click();
  assert.equal(app.callbacks.size, 1);
  app.motionChange();
  assert.equal(app.callbacks.size, 0);
  app.close();
});

test("unavailable canvas disables animation without breaking memory demo", () => {
  const app = setup({ canvas: false });
  assert.equal(app.callbacks.size, 0);
  assert.equal(app.window.document.getElementById("motion-toggle").disabled, true);
  app.window.document.querySelector('[data-scope="user"]').click();
  assert.match(app.window.document.getElementById("demo-scope").textContent, /PERSONAL/);
  app.close();
});

test("local navigation destinations exist", () => {
  const app = setup();
  for (const link of app.window.document.querySelectorAll('a[href^="#"]')) {
    const hash = link.getAttribute("href");
    if (hash !== "#") assert.ok(app.window.document.querySelector(hash), hash);
  }
  app.close();
});