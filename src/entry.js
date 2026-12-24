// Boot entry for the bundled build. The page entry stays dumb: one script tag.
window.__errors = [];
window.addEventListener("error", (e) => window.__errors.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) =>
  window.__errors.push(String(e.reason ?? e.error))
);

const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const response = await nativeFetch(input, init);
  if (!response.ok) window.__errors.push(`HTTP ${response.status} ${String(input)}`);
  return response;
};

const boot = document.getElementById("boot");
const state = document.getElementById("state");

import { startRide } from "./rider.js";

startRide()
  .then(() => {
    const canvas = document.querySelector("canvas");
    canvas?.addEventListener("webglcontextlost", () =>
      window.__errors.push("webgl context lost")
    );
    boot?.classList.add("gone");
  })
  .catch((err) => {
    console.error(err);
    const message = `failed: ${err.message}`;
    if (boot) boot.textContent = message;
    if (state) state.textContent = message;
  });