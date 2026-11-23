import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// The main app's faces: Inter Variable for text and Barlow Condensed 700 for titles and big numbers (--font-display).
import "@fontsource-variable/inter";
import "@fontsource/barlow-condensed/700.css";
import { App } from "./App.tsx";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
