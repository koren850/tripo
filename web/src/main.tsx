// The app's start: fonts, styles, then the first render once the saved language is set, then sync and the service worker.
// Fonts: each subset only downloads when the page uses its characters (latin-ext, cyrillic, greek). Other scripts
// (Hebrew, Arabic, CJK, Thai…) use the phone's own fonts.
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-ext-400.css";
import "@fontsource/inter/latin-ext-500.css";
import "@fontsource/inter/latin-ext-600.css";
import "@fontsource/inter/cyrillic-400.css";
import "@fontsource/inter/cyrillic-500.css";
import "@fontsource/inter/cyrillic-600.css";
import "@fontsource/inter/greek-400.css";
import "@fontsource/inter/greek-500.css";
import "@fontsource/inter/greek-600.css";
import "@fontsource/bricolage-grotesque/latin-700.css";
import "@fontsource/bricolage-grotesque/latin-ext-700.css";
import "./styles.css";
import App from "./App";
import { start } from "./data/sync";
import { registerSW } from "./sw-register";
import { bootLang, setLang } from "./i18n";

// Use the saved dictionary before the first render, so the app never flashes in the wrong language.
setLang(bootLang()).catch(() => {}).finally(() => {
  createRoot(document.getElementById("root")!).render(<App />);
  start();
  registerSW();
});
