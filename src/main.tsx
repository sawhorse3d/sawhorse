import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Self-hosted fonts (the desktop app works offline): the mock's three families and weights.
import "@fontsource/barlow-condensed/500.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/drawings.css";
import { App } from "./App";
import { starterShop } from "./cam/project";
import { defaultShop, saveShop, SHOP_KEY } from "./cam/store";

// A device with no CNC setup kept starts with the user's own bits, each on its job
// (src/cam/project.ts `starterShop`), so nothing is typed again in a new browser or on a new
// port. Not under a test driver: the specs start from the built-in shop.
try {
  if (!navigator.webdriver && localStorage.getItem(SHOP_KEY) === null) saveShop(starterShop(defaultShop()));
} catch {
  /* storage blocked: the built-in shop, and Project setup */
}

// ?theme=dark or ?theme=light forces a theme (screenshots, demos); otherwise follow the OS.
try {
  const theme = new URLSearchParams(location.search).get("theme");
  if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;
} catch {
  /* no location in some hosts */
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
