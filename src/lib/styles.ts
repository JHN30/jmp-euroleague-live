// Shared utility strings, kept out of component files so those export only components (React fast refresh).
export const selectClass =
  "rounded-field border border-base-300 bg-base-100 px-3 py-2 text-sm text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export const tableClass = "w-full border-collapse whitespace-nowrap text-xs sm:text-sm";
export const thClass =
  "border-b border-base-300 px-2 py-2.5 text-right text-[0.7rem] font-extrabold uppercase tracking-wider text-base-content/60 first:text-left";
export const tdClass = "border-b border-base-300/60 px-2 py-2.5 text-right tabular-nums first:text-left";

export const alertClass = {
  warning: "rounded-box border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-relaxed text-warning",
  error: "rounded-box border border-error/40 bg-error/10 px-4 py-3 text-sm leading-relaxed text-error",
};

export const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded-field";
