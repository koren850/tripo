// How the toy moves: turned by a finger, a mouse or the arrow keys, pulled a little out of its place, and back again. Only
// maths: no page, no clock. toy.ts asks for the next moment as long as something moves.

/** yaw: how far it is turned (radians, 0 faces the front, on and on in both directions). pitch: how far it nods, above 0
 *  it looks down. x, y: how far it is pulled out of its place (1: the size of the picture; y goes up). speed: the same
 *  four, per second. */
export type Pose = {
  yaw: number;
  pitch: number;
  x: number;
  y: number;
  speed: { yaw: number; pitch: number; x: number; y: number };
};

/** What moves it: "held" by a finger, "free" after letting go, or on its way "home" to face the front. */
export type Mode = "held" | "free" | "home";

/** Turning by a drag as long as the picture is wide: a bit more than half way round. */
const TURN = 3.8;
/** It nods until its top or its bottom shows well, and never stands on its head. */
export const NOD = 1;
/** How far it can be pulled, however far the finger goes. */
export const REACH = 0.13;
/** The fastest it spins, per second. */
const FASTEST = 9;
/** How quickly a spin dies down. */
const SLOWS = 2.6;
/** The longest step of the maths, in seconds: a spring needs small ones. */
const STEP = 1 / 120;

/** At rest, facing the front. */
export const still = (): Pose => ({ yaw: 0, pitch: 0, x: 0, y: 0, speed: { yaw: 0, pitch: 0, x: 0, y: 0 } });

const within = (value: number, most: number) => Math.max(-most, Math.min(most, value));
/** The nearest turn at which it faces the front. */
export const front = (yaw: number) => Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI;
/** Where a finger that went `far` pulls it to: along at first, then less and less, never further than REACH. */
export const pulled = (far: number) => REACH * Math.tanh((far * 0.35) / REACH);

/** Turned by a drag. right, down: how far the finger went, in sizes of the picture; seconds: how long it took. */
export function turn(pose: Pose, right: number, down: number, seconds: number) {
  const pitch = within(pose.pitch + down * TURN, NOD);
  const time = Math.max(seconds, 0.008);
  // The speed when it is let go: mostly that of the last movement, a little of the ones before, because fingers tremble.
  const speed = (now: number, before: number) => within(now * 0.6 + before * 0.4, FASTEST);
  pose.speed.yaw = speed((right * TURN) / time, pose.speed.yaw);
  pose.speed.pitch = speed((pitch - pose.pitch) / time, pose.speed.pitch);
  pose.yaw += right * TURN;
  pose.pitch = pitch;
}
/** A push by an arrow key: about a sixth of a half turn each time, more when it is held down. */
export function push(pose: Pose, right: number, down: number) {
  pose.speed.yaw = within(pose.speed.yaw + right * 1.4, FASTEST);
  pose.speed.pitch = within(pose.speed.pitch + down * 1.4, FASTEST);
}

/** One value on a spring. strength: how fast it wants back; brake: 1 stops without swinging past, less swings a little. */
function spring(pose: Pose, of: "yaw" | "pitch" | "x" | "y", to: number, strength: number, brake: number, dt: number) {
  const pull = strength * strength * (to - pose[of]) - 2 * brake * strength * pose.speed[of];
  pose.speed[of] += pull * dt;
  pose[of] += pose.speed[of] * dt;
}

/** `seconds` later. to: where the finger pulls it. Says whether anything still moves. */
export function move(pose: Pose, mode: Mode, seconds: number, to = { x: 0, y: 0 }): boolean {
  const steps = Math.max(1, Math.ceil(seconds / STEP));
  const dt = seconds / steps;
  for (let i = 0; i < steps; i++) {
    spring(pose, "x", to.x, 16, mode === "held" ? 0.9 : 0.42, dt);
    spring(pose, "y", to.y, 16, mode === "held" ? 0.9 : 0.42, dt);
    if (mode === "home") {
      spring(pose, "yaw", front(pose.yaw), 4, 0.75, dt);
      spring(pose, "pitch", 0, 4, 0.75, dt);
    } else if (mode === "free") {
      pose.yaw += pose.speed.yaw * dt;
      pose.pitch = within(pose.pitch + pose.speed.pitch * dt, NOD);
      pose.speed.yaw *= Math.exp(-SLOWS * dt);
      pose.speed.pitch *= Math.exp(-SLOWS * 1.5 * dt);
    }
  }
  const { speed } = pose;
  const rests = (value: number, goal: number, fast: number) =>
    Math.abs(value - goal) < 0.0008 && Math.abs(fast) < 0.008;
  const inPlace = rests(pose.x, to.x, speed.x) && rests(pose.y, to.y, speed.y);
  if (inPlace) (Object.assign(pose, to), (speed.x = speed.y = 0));
  if (mode === "held") return !inPlace; // (the finger itself says when it turns)
  const goal = mode === "home" ? { yaw: front(pose.yaw), pitch: 0 } : pose;
  const turned = rests(pose.yaw, goal.yaw, speed.yaw) && rests(pose.pitch, goal.pitch, speed.pitch);
  if (turned) {
    // (facing the front counts from 0 again, so that the numbers stay small)
    if (mode === "home") pose.yaw = pose.pitch = 0;
    speed.yaw = speed.pitch = 0;
  }
  return !(turned && inPlace);
}
