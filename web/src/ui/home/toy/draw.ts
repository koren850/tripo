// Draws the 3D toy with WebGL, without a library: one shape (mesh.ts), four colours, and the light of a small photo studio.
// The light stays where it is while the toy turns, so the shine wanders over it as on real vinyl.
//
// What the light is made of, all worked out for each pixel in PAINT below:
//   - a lamp above on the left, and brightness from all around (more from above than from below)
//   - three bright panels, two at the sides and a long one behind, which are seen as reflections in the varnish
//   - less of all that where the toy is not `open`: between its parts and below the ears and brows
import type { Mesh } from "./mesh";
import { STEPS } from "./mesh";
import type { Pose } from "./motion";

/** The canvas is this much larger than the picture it stands on, so that a turned or pulled toy isn't cut off. */
export const ROOM = 1.4;
/** How far away the camera is, in units of the model. The toy is flattest from far away; from here it looks round. */
const AWAY = 7.6;
/** The flat picture (static/tripo.svg) is 800 wide, and 410 of it are one unit of the model; the model's middle is 9 above
 *  the picture's. With these the toy appears exactly where the flat one was. */
const PICTURE = 800 / 410;
const MIDDLE = 9 / 410;
/** Seen from a little above. */
const FROM_ABOVE = 0.05;

/** Red, yellow, white, black (the order in toy.bin), as amounts of light; and how strongly the varnish mirrors. */
const COLOURS = [
  [1, 0.0137, 0.0704, 0.35],
  [1, 0.6654, 0, 0.35],
  [1, 1, 1, 0.32],
  [0.004, 0.004, 0.004, 0.42],
];

const PLACE = `
attribute vec4 point; // w: how open it is, 0 to 255
attribute vec4 normal;
uniform mat3 turn;
uniform vec4 view; // x, y: where the toy's middle is; z: size; w: how far away the camera is
varying vec3 at;
varying vec3 facing;
varying float light;
void main() {
  at = turn * point.xyz;
  facing = turn * normal.xyz;
  light = point.w / 255.0;
  float depth = view.w - at.z; // from the camera; everything lies between 1.6 before and behind the middle
  gl_Position = vec4((at.xy + view.xy) * view.z * view.w, (depth * view.w - view.w * view.w + 2.56) / 1.6, depth);
}`;

const PAINT = `
precision highp float;
uniform vec4 colour; // w: how strongly the varnish mirrors
uniform float away;
varying vec3 at;
varying vec3 facing;
varying float light;

const vec3 LAMP = vec3(-0.3331, 0.6384, 0.6939);

/* How much of a bright panel is seen in direction r. It stands at middle * far, across x and y, half as large as size; its
   edges are soft, because the varnish isn't a perfect mirror. */
float panel(vec3 r, vec3 middle, float far, vec3 x, vec3 y, vec2 size) {
  float ahead = dot(r, middle);
  if (ahead <= 0.05) return 0.0;
  vec3 hit = r * far / ahead;
  vec2 inside = size - abs(vec2(dot(hit, x), dot(hit, y)));
  vec2 seen = smoothstep(-0.9, 0.9, inside);
  return seen.x * seen.y;
}

void main() {
  vec3 n = normalize(facing);
  vec3 eye = normalize(vec3(0.0, 0.0, away) - at);
  vec3 r = reflect(-eye, n);
  float shade = light;

  // what the colour itself gives back
  float lamp = max(dot(n, LAMP), 0.0);
  float all = 0.62 * mix(0.45, 1.0, n.y * 0.5 + 0.5);
  float panels = 0.265 * max(dot(n, vec3(-0.499, 0.665, 0.555)), 0.0) + 0.108 * max(dot(n, vec3(0.909, 0.26, 0.325)), 0.0)
    + 0.24 * max(dot(n, vec3(0.0, 0.868, -0.496)), 0.0);
  vec3 seen = colour.rgb * (0.637 * lamp * smoothstep(0.1, 0.75, light) + (all + panels) * mix(0.35, 1.0, shade));

  // White on a white page would have no outline: towards its edge the white gets the blue grey of the flat picture.
  float slant = 1.0 - max(dot(n, eye), 0.0); // 0 looked at from the front, 1 along the surface
  seen = mix(min(seen, vec3(1.0)), vec3(0.43, 0.51, 0.66), colour.b * 0.9 * smoothstep(0.35, 0.95, slant));

  // The same for black on a dark page (only black has no red in it): a little grey.
  seen += (1.0 - colour.r) * 0.07 * smoothstep(0.35, 0.95, slant);

  // what the varnish mirrors: more the flatter it is looked at
  float edge = pow(slant, 5.0);
  float mirrors = colour.w * mix(0.04, 1.0, edge * (1.0 - 0.8 * colour.b)) * mix(0.2, 1.0, shade);
  float bright = 4.5 * panel(r, vec3(-0.499, 0.665, 0.555), 9.01, vec3(0.743, 0.0, 0.669), vec3(0.445, 0.746, -0.494), vec2(2.5, 1.5))
    + 2.0 * panel(r, vec3(0.909, 0.26, 0.325), 7.7, vec3(-0.336, 0.0, 0.942), vec3(-0.245, 0.966, -0.087), vec2(1.0, 2.5))
    + 4.5 * panel(r, vec3(0.0, 0.868, -0.496), 8.06, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.496, 0.868), vec2(4.5, 0.6));
  // the lamp in the varnish: a small spot with a soft rim (the usual formula for a rough mirror, GGX)
  vec3 middle = normalize(LAMP + eye);
  float to = max(dot(n, middle), 0.0);
  float spread = to * to * (0.0012 - 1.0) + 1.0;
  float spot = min(0.0012 / (3.1416 * spread * spread), 60.0) * 0.5 * lamp;
  seen += mirrors * (bright + spot);

  // from amounts of light to what a screen shows
  gl_FragColor = vec4(pow(min(seen, vec3(1.0)), vec3(1.0 / 2.2)), 1.0);
}`;

/** Prepares the canvas and gives the function that draws a pose. Null when this browser can't. */
export function painter(canvas: HTMLCanvasElement, mesh: Mesh): ((pose: Pose) => void) | null {
  const gl = canvas.getContext("webgl", { antialias: true, alpha: true, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;

  const program = gl.createProgram();
  for (const [type, text] of [
    [gl.VERTEX_SHADER, PLACE],
    [gl.FRAGMENT_SHADER, PAINT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  /** Four numbers for each point. asOne: whether the largest whole number means 1. */
  const give = (name: string, values: Int16Array, asOne: boolean) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    const where = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(where);
    gl.vertexAttribPointer(where, 4, gl.SHORT, asOne, 0, 0);
  };
  give("point", mesh.points, false);
  give("normal", mesh.normals, true);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [turn, view, colour] = [uniform("turn"), uniform("view"), uniform("colour")];
  gl.uniform1f(uniform("away"), AWAY);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);

  return ({ yaw, pitch, x, y }) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(turn, false, turned(yaw, pitch + FROM_ABOVE, 1 / STEPS));
    gl.uniform4f(view, x * PICTURE, y * PICTURE + MIDDLE, 2 / (PICTURE * ROOM), AWAY);
    let from = 0;
    mesh.parts.forEach((triangles, i) => {
      gl.uniform4fv(colour, COLOURS[i]);
      gl.drawElements(gl.TRIANGLES, triangles * 3, gl.UNSIGNED_SHORT, from * 6); // (3 points of 2 bytes)
      from += triangles;
    });
  };
}

/** The matrix that turns the toy: first round its upright axis, then nodding. Column by column, as WebGL wants it. */
export function turned(yaw: number, pitch: number, scale = 1): number[] {
  const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
  const [t, d] = [Math.sin(pitch), Math.cos(pitch)];
  return [c, t * s, -d * s, 0, d, t, s, -t * c, d * c].map((value) => value * scale);
}
