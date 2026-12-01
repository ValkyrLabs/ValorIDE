const examples = {
  project: {
    scope: "PROJECT / EXAMPLE",
    question: "What should I know before starting?",
    answer: "This project uses TypeScript and named exports. Keep validation in the existing schema layer, and add a test for every behavior change.",
    source: "◈   Project conventions · decision",
  },
  organization: {
    scope: "TEAM / EXAMPLE",
    question: "How does this team ship changes?",
    answer: "Every change needs a review and local tests. Validate in staging before production. Preserve existing access controls and document meaningful architectural decisions.",
    source: "◈   Team standards · shared knowledge",
  },
  user: {
    scope: "PERSONAL / EXAMPLE",
    question: "Can we pick up where I left off?",
    answer: "You prefer concise explanations, practical next steps, and examples in TypeScript. Start with the smallest useful change, then explain the trade-offs.",
    source: "◈   Working preferences · personal context",
  },
};

function selectScope(scope) {
  const example = examples[scope];
  if (!example) return;
  document.querySelectorAll("[data-scope]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.scope === scope));
  });
  for (const key of ["question", "answer", "scope", "source"]) {
    document.getElementById(`demo-${key}`).textContent = example[key];
  }
}
document.querySelectorAll("[data-scope]").forEach((button) => {
  button.addEventListener("click", () => selectScope(button.dataset.scope));
});
document.querySelectorAll("[data-demo-link]").forEach((link) => {
  link.addEventListener("click", () => selectScope(link.dataset.demoLink));
});

// A genuine 3D point cloud, projected onto a 2D canvas. No CDN or WebGL dependency.
const canvas = document.getElementById("memory-canvas");
const visual = document.getElementById("memory-visual");
const toggle = document.getElementById("motion-toggle");
const context = canvas.getContext("2d");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let paused = reducedMotion.matches;
let visible = true;
let width = 0;
let height = 0;
let frame = 0;
let lastTime = 0;
let rotation = 0.35;
let pointerX = 0;
let pointerY = 0;
let tiltX = 0;
let tiltY = 0;
let disposed = false;

function updateToggle() {
  toggle.setAttribute("aria-pressed", String(paused));
  toggle.setAttribute("aria-label", paused ? "Play 3D animation" : "Pause 3D animation");
  toggle.textContent = paused ? "▶" : "Ⅱ";
}
updateToggle();

// Deterministic geometry keeps the composition consistent across refreshes.
let seed = 4719;
function random() {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}
const points = Array.from({ length: 230 }, (_, index) => {
  const y = 1 - (index / 229) * 2;
  const radius = Math.sqrt(1 - y * y);
  const angle = index * Math.PI * (3 - Math.sqrt(5));
  const depth = 0.82 + random() * 0.18;
  return {
    x: Math.cos(angle) * radius * depth,
    y: y * depth,
    z: Math.sin(angle) * radius * depth,
    size: 1.5 + random() * 3.7,
    blue: index % 19 === 0,
  };
});
const edges = [];
for (let a = 0; a < points.length; a++) {
  for (let b = a + 1; b < points.length; b++) {
    const p = points[a], q = points[b];
    const distance = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    if (distance < 0.38) edges.push([a, b]);
  }
}

function draw() {
  if (!context || !width || !height) return;
  context.clearRect(0, 0, width, height);
  const scale = Math.min(width * 0.40, height * 0.36);
  const centerX = width * 0.51;
  const centerY = height * 0.49;
  const yaw = rotation + tiltX;
  const pitch = -0.18 + tiltY;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  const projected = points.map((point) => {
    const x = point.x * cy + point.z * sy;
    const z = -point.x * sy + point.z * cy;
    const y = point.y * cx - z * sx;
    const depth = point.y * sx + z * cx;
    const perspective = 3.8 / (3.8 - depth);
    return { x: centerX + x * scale * perspective, y: centerY + y * scale * perspective,
      z: depth, perspective, point };
  });

  const halo = context.createRadialGradient(centerX, centerY, 0, centerX, centerY, scale * 1.25);
  halo.addColorStop(0, "rgba(151,174,83,0.18)");
  halo.addColorStop(0.65, "rgba(166,185,119,0.07)");
  halo.addColorStop(1, "rgba(166,185,119,0)");
  context.fillStyle = halo;
  context.fillRect(0, 0, width, height);

  for (const [a, b] of edges) {
    const p = projected[a], q = projected[b];
    const opacity = 0.10 + ((p.z + q.z + 2) / 4) * 0.30;
    context.strokeStyle = `rgba(101,126,55,${opacity})`;
    context.lineWidth = 0.65;
    context.beginPath();
    context.moveTo(p.x, p.y);
    context.lineTo(q.x, q.y);
    context.stroke();
  }
  projected.sort((a, b) => a.z - b.z).forEach(({ x, y, z, perspective, point }) => {
    const radius = point.size * perspective;
    if (point.blue) {
      context.beginPath();
      context.arc(x, y, radius + 5, 0, Math.PI * 2);
      context.fillStyle = "rgba(36,79,232,0.08)";
      context.fill();
    }
    const light = context.createRadialGradient(x - radius * 0.35, y - radius * 0.4, 0, x, y, radius);
    if (point.blue) {
      light.addColorStop(0, "#8fa6ff");
      light.addColorStop(1, "#244fe8");
    } else {
      light.addColorStop(0, z > 0 ? "#d0db95" : "#c8cfad");
      light.addColorStop(0.5, z > 0 ? "#8a9f48" : "#a8b18e");
      light.addColorStop(1, z > 0 ? "#536c2d" : "#8d9a77");
    }
    context.globalAlpha = 0.55 + ((z + 1) / 2) * 0.45;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = light;
    context.fill();
    context.globalAlpha = 1;
  });
}

function animate(time) {
  frame = 0;
  if (disposed || paused || !visible || document.hidden || !context) return;
  const delta = lastTime ? Math.min(time - lastTime, 50) : 16;
  lastTime = time;
  rotation += delta * 0.000085;
  tiltX += (pointerX - tiltX) * 0.045;
  tiltY += (pointerY - tiltY) * 0.045;
  draw();
  frame = requestAnimationFrame(animate);
}
function syncAnimation() {
  cancelAnimationFrame(frame);
  frame = 0;
  lastTime = 0;
  if (!disposed && !paused && visible && !document.hidden && context) {
    frame = requestAnimationFrame(animate);
  }
}
function resize() {
  const bounds = visual.getBoundingClientRect();
  width = bounds.width;
  height = bounds.height;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  context?.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}
function onPointerMove(event) {
  if (paused || reducedMotion.matches || event.pointerType === "touch") return;
  const bounds = visual.getBoundingClientRect();
  pointerX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 0.6;
  pointerY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 0.35;
}
function onPointerLeave() { pointerX = 0; pointerY = 0; }
function onToggle() {
  paused = !paused;
  updateToggle();
  syncAnimation();
}
function onMotionChange() {
  paused = reducedMotion.matches;
  pointerX = pointerY = tiltX = tiltY = 0;
  updateToggle();
  draw();
  syncAnimation();
}
function onPageHide(event) {
  cancelAnimationFrame(frame);
  if (event.persisted) return;
  disposed = true;
  resizeObserver.disconnect();
  intersectionObserver.disconnect();
  visual.removeEventListener("pointermove", onPointerMove);
  visual.removeEventListener("pointerleave", onPointerLeave);
  toggle.removeEventListener("click", onToggle);
  reducedMotion.removeEventListener("change", onMotionChange);
  document.removeEventListener("visibilitychange", syncAnimation);
  window.removeEventListener("pagehide", onPageHide);
  window.removeEventListener("pageshow", syncAnimation);
}
const resizeObserver = new ResizeObserver(resize);
const intersectionObserver = new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  syncAnimation();
});
resizeObserver.observe(visual);
intersectionObserver.observe(visual);
visual.addEventListener("pointermove", onPointerMove);
visual.addEventListener("pointerleave", onPointerLeave);
toggle.addEventListener("click", onToggle);
reducedMotion.addEventListener("change", onMotionChange);
document.addEventListener("visibilitychange", syncAnimation);
window.addEventListener("pagehide", onPageHide);
window.addEventListener("pageshow", syncAnimation);
if (!context) {
  toggle.disabled = true;
  canvas.setAttribute("aria-label", "Connected memory constellation. Canvas rendering is unavailable.");
}
resize();
syncAnimation();