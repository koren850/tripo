// The 3D toy, put together: fetches its shape, draws it on a canvas (draw.ts), and moves it (motion.ts) when someone drags
// it or presses an arrow key. Loaded by Toy.tsx when the page has nothing better to do.
//
// It draws only while something moves. At rest, out of view or in a hidden tab nothing runs at all.
import { ROOM, painter } from "./draw";
import { readMesh, type Mesh } from "./mesh";
import { NOD, front, move, pulled, push, still, turn, type Mode } from "./motion";
import shape from "./toy.bin?url";

/** After this long without a touch it turns back to face the front. */
const PATIENCE = 4000;
/** More pixels than this for each of the page's can't be seen, and cost a phone its battery. */
const SHARPEST = 2;
/** The arrow keys, as [right, down]. */
const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

async function fetchMesh(signal: AbortSignal): Promise<Mesh> {
  const res = await fetch(shape, { signal });
  if (!res.ok || !res.body) throw new Error(`toy: ${res.status}`);
  const plain = res.body.pipeThrough(new DecompressionStream("deflate-raw"));
  return readMesh(new Uint8Array(await new Response(plain).arrayBuffer()));
}

/** Brings the toy to life on `canvas`, which fills `box`. onShow says whether it can be seen: false when the browser took
 *  the graphics away, so that the flat picture comes back. Ends with the signal; throws when it can't be shown here. */
export async function startToy(
  box: HTMLElement,
  canvas: HTMLCanvasElement,
  onShow: (shown: boolean) => void,
  signal: AbortSignal,
) {
  const mesh = await fetchMesh(signal);
  signal.throwIfAborted();
  let paint = painter(canvas, mesh);
  if (!paint) throw new Error("toy: no WebGL");

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const pose = still();
  let mode: Mode = "home";
  let inView = true;
  let frame = 0; // the next drawing, 0 when none is asked for
  let before = 0; // when the last one was
  let waiting = 0; // the timer until it faces the front again
  let finger: { id: number; x: number; y: number; fromX: number; fromY: number; time: number } | null = null;
  let to = { x: 0, y: 0 }; // where the finger pulls it

  /* ---------- drawing ---------- */
  const draw = (now: number) => {
    // (after a pause the time since the last drawing means nothing)
    const seconds = before ? Math.min((now - before) / 1000, 0.05) : 1 / 60;
    const moves = move(pose, mode, seconds, to);
    paint?.(pose);
    frame = moves && inView ? requestAnimationFrame(draw) : 0;
    before = frame ? now : 0;
  };
  const wake = () => {
    if (!frame && inView && paint) frame = requestAnimationFrame(draw);
  };
  const fit = () => {
    const size = Math.round(box.clientWidth * ROOM * Math.min(devicePixelRatio || 1, SHARPEST));
    // (both sides: a new canvas is 300 wide and 150 high)
    if (!size || (size === canvas.width && size === canvas.height)) return;
    canvas.width = canvas.height = size; // (this wipes it)
    paint?.(pose);
  };
  /** Let go of, or pushed by a key: it goes on by itself, and after a while faces the front again. With reduced motion it
   *  stays as it was left. */
  const release = () => {
    mode = "free";
    clearTimeout(waiting);
    if (!calm.matches)
      waiting = window.setTimeout(() => {
        mode = "home";
        wake();
      }, PATIENCE);
    wake();
  };

  /* ---------- finger, mouse, keys ---------- */
  const on = <K extends keyof HTMLElementEventMap>(type: K, listener: (e: HTMLElementEventMap[K]) => void) =>
    box.addEventListener(type, listener, { signal });
  on("pointerdown", (e) => {
    if (finger || e.button) return;
    finger = { id: e.pointerId, x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY, time: e.timeStamp };
    box.setPointerCapture(e.pointerId);
    clearTimeout(waiting);
    mode = "held";
    pose.speed.yaw = pose.speed.pitch = 0;
  });
  on("pointermove", (e) => {
    if (finger?.id !== e.pointerId) return;
    if (!e.buttons) return letGo(e); // let go where the page wasn't told, as in the menu of a right click
    const size = box.clientWidth;
    turn(pose, (e.clientX - finger.x) / size, (e.clientY - finger.y) / size, (e.timeStamp - finger.time) / 1000);
    if (!calm.matches)
      to = { x: pulled((e.clientX - finger.fromX) / size), y: -pulled((e.clientY - finger.fromY) / size) };
    finger = { ...finger, x: e.clientX, y: e.clientY, time: e.timeStamp };
    wake();
  });
  const letGo = (e: PointerEvent) => {
    if (finger?.id !== e.pointerId) return;
    // Held still before letting go, or the page took over to scroll: no spin.
    if (calm.matches || e.type !== "pointerup" || e.timeStamp - finger.time > 80) pose.speed.yaw = pose.speed.pitch = 0;
    finger = null;
    to = { x: 0, y: 0 };
    release();
  };
  // (Safari would select the page's words on the way, although nothing here can be selected)
  on("selectstart", (e) => e.preventDefault());
  on("pointerup", letGo);
  on("pointercancel", letGo);
  on("lostpointercapture", letGo);
  on("keydown", (e) => {
    const [right, down] = KEYS[e.key] || [];
    if (e.metaKey || e.ctrlKey || e.altKey || finger || right === undefined || down === undefined) return;
    e.preventDefault(); // (the page would scroll)
    if (calm.matches) {
      pose.yaw += right * 0.5;
      pose.pitch = Math.max(-NOD, Math.min(NOD, pose.pitch + down * 0.3));
    } else {
      if (mode === "home") pose.speed.yaw = pose.speed.pitch = 0;
      push(pose, right, down);
    }
    release();
  });

  /* ---------- the browser around it ---------- */
  const resizes = new ResizeObserver(fit);
  resizes.observe(box);
  addEventListener("resize", fit, { signal }); // (zoomed, or on another screen: the same size, but other pixels)
  const views = new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting; // (the last is the newest)
    if (inView) wake();
  });
  views.observe(box);
  // Phones take the graphics away from a page in the background, and give them back later.
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault(); // (else they never come back)
      paint = null;
      onShow(false);
    },
    { signal },
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      paint = painter(canvas, mesh);
      paint?.(pose);
      onShow(!!paint);
    },
    { signal },
  );
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    clearTimeout(waiting);
    resizes.disconnect();
    views.disconnect();
    canvas.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at a time
  });

  fit();
  onShow(true);
  // A look to the side as a greeting: it says that this one can be turned.
  if (!calm.matches) {
    pose.yaw = front(pose.yaw);
    pose.speed.yaw = -5.5;
    wake();
  }
}
