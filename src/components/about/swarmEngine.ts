/**
 * Swarm multi-cursor block builder inspired by habom2310/swarm-build.
 * A swarm of institute-colored named cursors drags bounding boxes with live
 * dimension badges, sweeps container blocks into view, and types plain-text
 * blocks character-by-character while tracking the live caret position — all
 * with zero layout shift and full DOM restoration on finish/unmount.
 */

export interface SwarmAgent {
  name: string;
  color: string;
  text?: string;
}

const LIGHT_MODE_INSTITUTE_COLOR_MAP: Record<string, string> = {
  "#4690f0": "#3b82f6", // SIST - sky blue
  "#00a650": "#00a650", // SPST - emerald
  "#f39800": "#f39800", // SLST - amber orange
  "#000000": "#27272a", // SCA  - charcoal ink
  "#7d3c92": "#9333ea", // SEM  - vivid purple
  "#a40050": "#c81e6a", // IH   - crimson rose
  "#101f5b": "#2347a8", // BME  - royal navy (brighter than #101f5b for legibility)
  "#2800ae": "#5335e6", // IMS  - electric indigo (distinct from BME & SEM)
};

const DARK_MODE_INSTITUTE_COLOR_MAP: Record<string, string> = {
  "#4690f0": "#5ba8ff", // SIST - bright sky blue
  "#00a650": "#18be68", // SPST - bright emerald
  "#f39800": "#f5a623", // SLST - warm amber
  "#000000": "#949aa8", // SCA  - neutral cool gray
  "#7d3c92": "#b366e6", // SEM  - orchid purple
  "#a40050": "#eb4588", // IH   - bright rose
  "#101f5b": "#4b73e8", // BME  - vivid royal blue
  "#2800ae": "#8561ff", // IMS  - electric violet
};

/**
 * Adapts institute brand hex colors for clear visual distinction in both light
 * and dark themes while staying faithful to each institute's hue family.
 */
export function adaptInstituteColor(hex: string, isDark: boolean): string {
  const key = hex.toLowerCase();
  return isDark
    ? (DARK_MODE_INSTITUTE_COLOR_MAP[key] ?? hex)
    : (LIGHT_MODE_INSTITUTE_COLOR_MAP[key] ?? hex);
}

export const MAIN_INSTITUTE_NAMES = [
  "信息科学与技术学院",
  "物质科学与技术学院",
  "生命科学与技术学院",
  "创意与艺术学院",
  "创业与管理学院",
  "人文科学研究院",
  "生物医学工程学院",
  "数学科学研究所",
] as const;

/**
 * The 4 founding schools of ShanghaiTech (SPST, SLST, SIST, SEM), used as the
 * primary brand accent palette on the About page.
 */
export function getFoundingSchoolAgents(isDark: boolean): SwarmAgent[] {
  const base: SwarmAgent[] = [
    { name: "SPST", color: "#00a650", text: "#ffffff" },
    { name: "SLST", color: "#f39800", text: "#ffffff" },
    { name: "SIST", color: "#4690f0", text: "#ffffff" },
    { name: "SEM", color: "#7d3c92", text: "#ffffff" },
  ];
  return base.map((a) => ({
    ...a,
    color: adaptInstituteColor(a.color, isDark),
  }));
}

/**
 * Returns the 8 main ShanghaiTech institutes with their authentic CourseBench
 * colors matching `src/constants/institutes.ts`, with lifted luminance in dark
 * mode so SCA, BME, IMS, SEM, and IH remain clearly distinguishable.
 */
export function getMainInstituteAgents(isDark: boolean): SwarmAgent[] {
  const base: SwarmAgent[] = [
    { name: "SIST", color: "#4690f0", text: "#ffffff" },
    { name: "SPST", color: "#00a650", text: "#ffffff" },
    { name: "SLST", color: "#f39800", text: "#ffffff" },
    { name: "SCA", color: "#000000", text: "#ffffff" },
    { name: "SEM", color: "#7d3c92", text: "#ffffff" },
    { name: "IH", color: "#a40050", text: "#ffffff" },
    { name: "BME", color: "#101f5b", text: "#ffffff" },
    { name: "IMS", color: "#2800ae", text: "#ffffff" },
  ];
  return base.map((a) => ({
    ...a,
    color: adaptInstituteColor(a.color, isDark),
  }));
}

export const MAIN_INSTITUTE_AGENTS: SwarmAgent[] = getMainInstituteAgents(false);

/**
 * 10 parallel cursor workers using all 8 authentic institute colors for high
 * concurrency without introducing off-palette colors.
 */
export function getCoursebenchSwarmAgents(isDark: boolean): SwarmAgent[] {
  return [
    ...getMainInstituteAgents(isDark),
    { name: "SIST", color: "#4690f0", text: "#ffffff" },
    { name: "SPST", color: "#00a650", text: "#ffffff" },
  ];
}

export const COURSEBENCH_SWARM_AGENTS: SwarmAgent[] =
  getCoursebenchSwarmAgents(false);

export type SwarmPhase = "building" | "waiting_scroll" | "done";

export interface SwarmController {
  finished: Promise<void>;
  finish: () => void;
  destroy: () => void;
}

export interface SwarmOptions {
  root: HTMLElement;
  agents?: SwarmAgent[];
  /** Overall animation speed multiplier (lower = slower, more deliberate). Default 0.72. */
  speed?: number;
  /** Typing speed multiplier (lower = slower typing). Default 0.85. */
  typeSpeed?: number;
  forceMotion?: boolean;
  zIndex?: number;
  onProgress?: (
    built: number,
    total: number,
    phase: SwarmPhase,
    lastAgent?: string,
  ) => void;
  onDone?: () => void;
}

const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 2);
const easeIn = (t: number) => t * t;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const HIDDEN_CLIP = "inset(0 0 100% 0)";
const sweepClip = (progress: number) =>
  `inset(-36px -36px calc(${(1 - progress) * 100}% - ${progress * 36}px) -36px)`;

const ABORT = Symbol("swarm-aborted");

function createEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  styles: Partial<CSSStyleDeclaration>,
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node.style, styles);
  parent?.appendChild(node);
  return node;
}

function createCursorSvg(color: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "20");
  svg.setAttribute("viewBox", "0 0 16 20");
  Object.assign(svg.style, {
    display: "block",
    filter: "drop-shadow(0 1px 2px rgba(0, 0, 0, 0.28))",
  });

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M1.5 1.5v15l4-4 3 6.2 2.6-1.2-3-6.1h5.6z");
  path.setAttribute("fill", color);
  path.setAttribute("stroke", "#ffffff");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

/**
 * Returns plain text if the element contains only text nodes and is short enough
 * for character-by-character typing with zero layout shift.
 */
function getTypeableText(node: HTMLElement): string | null {
  if (node.dataset.swarmNoType !== undefined) return null;
  const children = Array.from(node.childNodes);
  if (children.length === 0) return null;
  if (!children.every((n) => n.nodeType === Node.TEXT_NODE)) return null;
  const text = node.textContent ?? "";
  return text.trim().length > 0 && text.length <= 240 ? text : null;
}

interface SwarmTask {
  node: HTMLElement;
  originalClip: string;
  radius: string;
  text: string | null;
  parent: SwarmTask | null;
  seen: boolean;
  taken: boolean;
  built: boolean;
  restore: (() => void) | null;
  rect: () => DOMRect;
}

interface Tween {
  t: number;
  duration: number;
  update: (t: number) => void;
  resolve: () => void;
  reject: (err: unknown) => void;
}

export function startSwarmBuild(options: SwarmOptions): SwarmController {
  const {
    root,
    agents = COURSEBENCH_SWARM_AGENTS,
    speed = 0.95,
    typeSpeed = 1.08,
    forceMotion = false,
    zIndex = 1250,
    onProgress,
    onDone,
  } = options;

  const prefersReduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const nodes = Array.from(
    root.querySelectorAll<HTMLElement>("[data-swarm-block]"),
  ).filter((node) => {
    const r = node.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  });

  if (nodes.length === 0 || (prefersReduced && !forceMotion)) {
    for (const node of nodes) {
      node.dataset.swarmBuilt = "1";
      node.dispatchEvent(new CustomEvent("swarm-built"));
    }
    onProgress?.(nodes.length, nodes.length, "done");
    onDone?.();
    return {
      finished: Promise.resolve(),
      finish: () => {},
      destroy: () => {},
    };
  }

  const nodeToTask = new Map<HTMLElement, SwarmTask>();
  const tasks: SwarmTask[] = nodes.map((node) => {
    const task: SwarmTask = {
      node,
      originalClip: node.style.clipPath,
      radius: getComputedStyle(node).borderRadius || "8px",
      text: getTypeableText(node),
      parent: null,
      seen: false,
      taken: false,
      built: false,
      restore: null,
      rect: () => node.getBoundingClientRect(),
    };
    nodeToTask.set(node, task);
    return task;
  });

  // Resolve nested parent relationships so outer containers build before children.
  for (const task of tasks) {
    let cur = task.node.parentElement;
    while (cur && cur !== root) {
      const parentTask = nodeToTask.get(cur);
      if (parentTask) {
        task.parent = parentTask;
        break;
      }
      cur = cur.parentElement;
    }
  }

  // Reading order: top-to-bottom, left-to-right.
  tasks.sort((a, b) => {
    const ra = a.rect();
    const rb = b.rect();
    if (Math.abs(ra.top - rb.top) > 16) return ra.top - rb.top;
    return ra.left - rb.left;
  });

  // Hide all target blocks initially using clip-path (zero layout shift).
  for (const task of tasks) {
    delete task.node.dataset.swarmBuilt;
    task.node.dispatchEvent(new CustomEvent("swarm-reset"));
    task.node.style.clipPath = HIDDEN_CLIP;
  }

  let state: "running" | "ended" = "running";
  let fastForward = false;
  let builtCount = 0;
  let activeWorkers = 0;
  let lastAgentName = agents[0]?.name ?? "SIST";

  const emitProgress = () => {
    if (builtCount >= tasks.length) {
      onProgress?.(tasks.length, tasks.length, "done", lastAgentName);
    } else if (activeWorkers > 0) {
      onProgress?.(builtCount, tasks.length, "building", lastAgentName);
    } else {
      onProgress?.(builtCount, tasks.length, "waiting_scroll", lastAgentName);
    }
  };

  let resolveFinished!: () => void;
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });

  const stage = createEl(
    "div",
    {
      position: "fixed",
      inset: "0",
      overflow: "hidden",
      pointerEvents: "none",
      zIndex: String(zIndex),
    },
    document.body,
  );
  stage.setAttribute("aria-hidden", "true");

  const activeTweens = new Set<Tween>();
  const wakers = new Set<() => void>();
  const wake = () => {
    wakers.forEach((fn) => fn());
    wakers.clear();
  };

  const checkVisibleTasks = () => {
    let changed = false;
    const viewH = window.innerHeight || 900;
    for (const task of tasks) {
      if (task.seen) continue;
      const r = task.rect();
      if (r.top < viewH + 180 && r.bottom > -120) {
        task.seen = true;
        changed = true;
      }
    }
    if (changed) wake();
  };

  const observer = new IntersectionObserver(
    (entries) => {
      let changed = false;
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const task = nodeToTask.get(entry.target as HTMLElement);
          if (task && !task.seen) {
            task.seen = true;
            changed = true;
          }
        }
      }
      if (changed) wake();
    },
    { rootMargin: "160px 0px 160px 0px", threshold: 0 },
  );

  for (const task of tasks) {
    observer.observe(task.node);
  }
  checkVisibleTasks();

  window.addEventListener("scroll", checkVisibleTasks, { passive: true });
  window.addEventListener("resize", checkVisibleTasks, { passive: true });

  onProgress?.(0, tasks.length, "building", lastAgentName);

  const settleTween = (tw: Tween, t: number) => {
    tw.update(t);
    if (t >= 1) {
      activeTweens.delete(tw);
      tw.resolve();
    }
  };

  const tween = (seconds: number, update: (t: number) => void) =>
    new Promise<void>((resolve, reject) => {
      if (state === "ended") {
        reject(ABORT);
        return;
      }
      const tw: Tween = {
        t: 0,
        duration: Math.max(16, (seconds * 1000) / speed),
        update,
        resolve,
        reject,
      };
      if (fastForward) {
        settleTween(tw, 1);
      } else {
        activeTweens.add(tw);
      }
    });

  const count = Math.max(1, Math.min(agents.length, tasks.length));

  interface ActiveDragBox {
    task: SwarmTask;
    progress: number;
    node: HTMLDivElement;
    badge: HTMLSpanElement;
  }

  interface CursorRuntime {
    agent: SwarmAgent;
    node: HTMLDivElement;
    label: HTMLSpanElement;
    labelWidth: number;
    flip: boolean;
    x: number;
    y: number;
    scale: number;
    opacity: number;
    visible: boolean;
  }

  const activeBoxes = new Set<ActiveDragBox>();

  const cursors: CursorRuntime[] = Array.from({ length: count }, (_, idx) => {
    const agent = { text: "#ffffff", ...agents[idx % agents.length] };

    const node = createEl(
      "div",
      {
        position: "absolute",
        left: "0",
        top: "0",
        transformOrigin: "0 0",
        willChange: "transform, opacity",
        opacity: "1",
      },
      stage,
    );
    node.appendChild(createCursorSvg(agent.color));

    const label = createEl(
      "span",
      {
        position: "absolute",
        left: "14px",
        top: "17px",
        whiteSpace: "nowrap",
        borderRadius: "999px",
        padding: "2px 8px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "11px",
        fontWeight: "700",
        lineHeight: "16px",
        background: agent.color,
        color: agent.text ?? "#ffffff",
        border: "1px solid rgba(255, 255, 255, 0.35)",
        boxShadow: "0 2px 8px rgba(0,0,0,0.24)",
        transition: "transform 0.15s ease",
      },
      node,
    );
    label.textContent = agent.name;

    const angle = ((idx + 0.5) / count - 0.5) * Math.PI * 0.9;
    const reach = Math.hypot(window.innerWidth, window.innerHeight) * 0.58;
    const startX = window.innerWidth * 0.55 + Math.cos(angle) * reach;
    const startY = window.innerHeight * 0.45 + Math.sin(angle) * reach;

    node.style.transform = `translate3d(${startX}px, ${startY}px, 0)`;

    return {
      agent,
      node,
      label,
      labelWidth: 0,
      flip: false,
      x: startX,
      y: startY,
      scale: 1,
      opacity: 1,
      visible: true,
    };
  });

  const renderFrame = () => {
    for (const c of cursors) {
      c.node.style.transform = `translate3d(${c.x}px, ${c.y}px, 0) scale(${c.scale})`;
      c.node.style.opacity = c.visible ? String(c.opacity) : "0";
      c.labelWidth ||= c.label.offsetWidth || 44;
      const shouldFlip = c.x > window.innerWidth - c.labelWidth - 28;
      if (shouldFlip !== c.flip) {
        c.flip = shouldFlip;
        c.label.style.transform = shouldFlip
          ? "translateX(calc(-100% - 16px))"
          : "";
      }
    }
    for (const b of activeBoxes) {
      const r = b.task.rect();
      const w = b.progress * r.width;
      const h = b.progress * r.height;
      b.node.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`;
      b.node.style.width = `${Math.max(0, w)}px`;
      b.node.style.height = `${Math.max(0, h)}px`;
    }
  };

  let rafId = 0;
  let lastNow = 0;
  const tick = (now: number) => {
    if (state === "ended") return;
    const dt = lastNow ? Math.min(now - lastNow, 80) : 0;
    lastNow = now;
    for (const tw of [...activeTweens]) {
      tw.t += dt / tw.duration;
      settleTween(tw, Math.min(1, tw.t));
    }
    renderFrame();
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  const nextTask = async (cursor: CursorRuntime): Promise<SwarmTask | null> => {
    for (;;) {
      if (state === "ended") throw ABORT;
      const found = tasks.find(
        (t) =>
          !t.taken &&
          (fastForward || t.seen) &&
          (!t.parent || t.parent.built),
      );
      if (found) {
        found.taken = true;
        return found;
      }
      if (tasks.every((t) => t.taken)) return null;
      cursor.visible = false;
      emitProgress();
      await new Promise<void>((resolve) => wakers.add(resolve));
    }
  };

  const runWorker = async (cursor: CursorRuntime, index: number) => {
    if (index > 0) {
      await tween(0.045 * index, () => {});
    }

    for (;;) {
      const task = await nextTask(cursor);
      if (!task) break;

      activeWorkers += 1;
      // If the cursor was parked/hidden (e.g., while waiting for scroll),
      // re-enter cleanly from the nearest horizontal viewport edge instead of
      // teleporting from a stale position.
      if (!cursor.visible) {
        const targetRect = task.rect();
        const enterFromLeft = targetRect.left < window.innerWidth / 2;
        cursor.x = enterFromLeft ? -72 : window.innerWidth + 72;
        cursor.y = Math.max(
          48,
          Math.min(window.innerHeight - 48, targetRect.top),
        );
      }
      cursor.opacity = 1;
      cursor.visible = true;
      lastAgentName = cursor.agent.name;
      emitProgress();

      const startX = cursor.x;
      const startY = cursor.y;

      // 1. Glide cursor to top-left corner of the block.
      await tween(0.36, (t) => {
        const r = task.rect();
        const e = easeInOut(t);
        cursor.x = lerp(startX, r.left, e);
        cursor.y = lerp(startY, r.top, e);
      });

      // 2. Press down & drag the colored bounding box with live W × H tag.
      const boxNode = createEl(
        "div",
        {
          position: "absolute",
          left: "0",
          top: "0",
          width: "0",
          height: "0",
          border: `1.5px solid ${cursor.agent.color}`,
          borderRadius: task.radius,
          background: `${cursor.agent.color}16`,
          boxSizing: "border-box",
          opacity: "1",
        },
        stage,
      );

      const badge = createEl(
        "span",
        {
          position: "absolute",
          left: "50%",
          top: "100%",
          marginTop: "5px",
          transform: "translateX(-50%)",
          whiteSpace: "nowrap",
          borderRadius: "4px",
          padding: "1px 6px",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontSize: "10px",
          fontWeight: "600",
          lineHeight: "15px",
          fontVariantNumeric: "tabular-nums",
          background: cursor.agent.color,
          color: cursor.agent.text ?? "#ffffff",
          boxShadow: "0 2px 6px rgba(0,0,0,0.18)",
          visibility: "hidden",
        },
        boxNode,
      );

      const dragBox: ActiveDragBox = {
        task,
        progress: 0,
        node: boxNode,
        badge,
      };
      activeBoxes.add(dragBox);

      const initialRect = task.rect();
      if (initialRect.bottom > window.innerHeight - 28) {
        badge.style.top = "auto";
        badge.style.bottom = "4px";
        badge.style.marginTop = "0";
      }

      cursor.scale = 0.86;
      const areaRatio = Math.min(
        1,
        (initialRect.width * initialRect.height) /
          Math.max(1, window.innerWidth * window.innerHeight),
      );
      const dragDuration = 0.42 + areaRatio * 0.48;

      await tween(dragDuration, (t) => {
        const r = task.rect();
        const e = easeInOut(t);
        dragBox.progress = e;
        const w = Math.round(e * r.width);
        const h = Math.round(e * r.height);
        cursor.x = r.left + e * r.width;
        cursor.y = r.top + e * r.height;
        badge.style.visibility = w > 4 && h > 4 ? "visible" : "hidden";
        badge.textContent = `${w} × ${h}`;
      });

      cursor.scale = 1;

      // 3. Reveal content: live typing with caret tracking for plain text,
      //    or smooth sweep fill for card/container blocks.
      if (task.text) {
        const text = task.text;
        const originalNodes = Array.from(task.node.childNodes);
        const typedNode = document.createTextNode("");
        const caretNode = createEl("span", {
          display: "inline-block",
          width: "2px",
          height: "0.95em",
          verticalAlign: "-0.12em",
          background: cursor.agent.color,
          marginLeft: "1px",
          marginRight: "-3px",
        });
        const restNode = createEl("span", {
          color: "transparent",
          userSelect: "none",
        });
        restNode.textContent = text;

        const wrapper = createEl("span", {});
        wrapper.append(typedNode, caretNode, restNode);

        const restore = () => {
          if (task.restore) {
            task.restore = null;
            task.node.replaceChildren(...originalNodes);
          }
        };
        task.restore = restore;

        task.node.replaceChildren(wrapper);
        task.node.style.clipPath = task.originalClip;

        // Move cursor from bottom-right of box to the starting caret position.
        const fromX = cursor.x;
        const fromY = cursor.y;
        await tween(0.22, (t) => {
          const cr = caretNode.getBoundingClientRect();
          const e = easeInOut(t);
          cursor.x = lerp(fromX, cr.left + 2, e);
          cursor.y = lerp(fromY, cr.bottom - 2, e);
        });

        // Fade box border slightly while typing so the text & caret shine.
        boxNode.style.borderStyle = "dashed";
        boxNode.style.background = `${cursor.agent.color}0a`;

        const typeDuration =
          Math.min(1.55, 0.28 + text.length * 0.038) / typeSpeed;

        await tween(typeDuration, (t) => {
          const n = Math.min(text.length, Math.round(t * text.length));
          typedNode.data = text.slice(0, n);
          restNode.textContent = text.slice(n);
          const cr = caretNode.getBoundingClientRect();
          if (cr.width > 0 || cr.height > 0) {
            cursor.x = cr.left + 3;
            cursor.y = cr.bottom - 1;
          }
        });

        restore();
      } else {
        await tween(0.45, (t) => {
          task.node.style.clipPath = sweepClip(easeOut(t));
        });
        task.node.style.clipPath = task.originalClip;
      }

      task.built = true;
      task.node.dataset.swarmBuilt = "1";
      task.node.dispatchEvent(new CustomEvent("swarm-built"));
      builtCount += 1;
      activeWorkers = Math.max(0, activeWorkers - 1);
      lastAgentName = cursor.agent.name;
      emitProgress();
      wake();

      // Fade out the drag box smoothly after the block settles.
      tween(0.3, (t) => {
        boxNode.style.opacity = String(1 - t);
      })
        .catch(() => {})
        .finally(() => {
          activeBoxes.delete(dragBox);
          boxNode.remove();
        });
    }

    // Only animate an exit for cursors that are currently visible inside the
    // viewport; never unhide or teleport offscreen/parked cursors back in.
    const inViewport =
      cursor.visible &&
      cursor.x >= -16 &&
      cursor.x <= window.innerWidth + 16 &&
      cursor.y >= -16 &&
      cursor.y <= window.innerHeight + 16;

    if (!inViewport) {
      cursor.visible = false;
      return;
    }

    const fromX = cursor.x;
    const fromY = cursor.y;
    const distLeft = fromX;
    const distRight = window.innerWidth - fromX;
    const distTop = fromY;
    const distBottom = window.innerHeight - fromY;
    const minDist = Math.min(distLeft, distRight, distTop, distBottom);

    let exitX = fromX;
    let exitY = fromY;
    if (minDist === distLeft) {
      exitX = -110;
      exitY = fromY - 24;
    } else if (minDist === distRight) {
      exitX = window.innerWidth + 110;
      exitY = fromY - 24;
    } else if (minDist === distTop) {
      exitY = -90;
    } else {
      exitY = window.innerHeight + 90;
    }

    await tween(0.45, (t) => {
      const e = easeIn(t);
      cursor.x = lerp(fromX, exitX, e);
      cursor.y = lerp(fromY, exitY, e);
      cursor.opacity = Math.max(0, 1 - e * 1.15);
    });
    cursor.visible = false;
  };

  const cleanup = () => {
    if (state === "ended") return;
    state = "ended";
    cancelAnimationFrame(rafId);
    observer.disconnect();
    window.removeEventListener("scroll", checkVisibleTasks);
    window.removeEventListener("resize", checkVisibleTasks);
    for (const tw of [...activeTweens]) {
      activeTweens.delete(tw);
      tw.reject(ABORT);
    }
    for (const task of tasks) {
      task.restore?.();
      task.node.style.clipPath = task.originalClip;
    }
    activeBoxes.clear();
    stage.remove();
    wake();
    resolveFinished();
  };

  Promise.all(cursors.map((c, idx) => runWorker(c, idx)))
    .then(() => {
      cleanup();
      onProgress?.(tasks.length, tasks.length, "done", lastAgentName);
      onDone?.();
    })
    .catch((err) => {
      if (err !== ABORT) {
        cleanup();
        onDone?.();
      }
    });

  return {
    finished,
    finish: () => {
      if (state === "ended") return;
      fastForward = true;
      for (const task of tasks) {
        task.seen = true;
        task.restore?.();
        task.node.style.clipPath = task.originalClip;
        if (!task.built) {
          task.built = true;
          task.node.dataset.swarmBuilt = "1";
          task.node.dispatchEvent(new CustomEvent("swarm-built"));
        }
      }
      for (const tw of [...activeTweens]) {
        settleTween(tw, 1);
      }
      wake();
      cleanup();
      onProgress?.(tasks.length, tasks.length, "done", lastAgentName);
      onDone?.();
    },
    destroy: () => {
      cleanup();
    },
  };
}
