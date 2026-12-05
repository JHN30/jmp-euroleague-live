/**
 * Keeps only the newest answer from one source asked several ways (HTTP reads and stream events). `ask` numbers a
 * request as it is made, or an event as it arrives; `take` accepts an answer only when nothing asked later has been
 * applied already, so a slow older answer cannot replace a newer one.
 */
export function newestOnly() {
  let asked = 0,
    applied = 0;
  return {
    ask: () => ++asked,
    take(n: number) {
      if (n <= applied) return false;
      applied = n;
      return true;
    },
  };
}
