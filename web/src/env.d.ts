// Types the TypeScript compiler doesn't know by itself.
declare module "*.css";
interface Window {
  /** Set by static/start.js in a browser that is too old for the app: it has said so, and nothing starts. */
  tmTooOld?: boolean;
}
