// What the Worker's own two pages (/setup and /join) share: colours, controls, icons and Tripo. The app's colours are in
// web/src/styles/tokens.css; these are the same few.
/** The start of the head: encoding, size and icons. */
export const HEAD = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/favicon.svg" type="image/svg+xml">`;
/** The app's figure. */
export const TRIPO = `<img class="tripo" src="/tripo.svg" alt="" width="104" height="104" draggable="false">`;
/** The styles of both pages. */
export const STYLE = `:root{color-scheme:light dark;--bg:#e2f2f2;--panel:#fff;--ink:#0d0d0d;--muted:#475659;--line:#6b8184;--accent:#0c6b74;--on:#fff;--bad:#96101a}
@media(prefers-color-scheme:dark){:root{--bg:#0b1517;--panel:#15262a;--ink:#eef5f5;--muted:#a3b5b8;--line:#6b8184;--accent:#5cc8d1;--on:#0d0d0d;--bad:#ff8f85}}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}main{max-width:27rem;margin:0 auto;padding:max(24px,7vh) 16px 40px}
.tripo{display:block;margin:0 auto 12px}.card{background:var(--panel);border-radius:20px;padding:20px}
h1{font-size:24px;line-height:1.25;margin:0 0 4px;overflow-wrap:anywhere}p{margin:0 0 16px;color:var(--muted)}a{color:var(--accent)}label{display:block;font-weight:600;margin-bottom:4px}
input,button{box-sizing:border-box;width:100%;min-height:48px;font:inherit;border-radius:14px}input{padding:0 14px;border:1px solid var(--line);background:none;color:inherit;margin-bottom:4px}
button{border:0;background:var(--accent);color:var(--on);font-weight:600;cursor:pointer}:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.bad{color:var(--bad)}`;
