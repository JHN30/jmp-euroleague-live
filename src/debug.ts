/// <reference types="vite/client" />
/** Debug mode lists the Source health tab: the Vite dev build, or any build opened with `?debug` in the address. */
export const debugMode = () => import.meta.env.DEV || new URLSearchParams(location.search).has("debug");
