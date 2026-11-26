import { useEffect, useState } from "react";

/**
 * The element's content size in CSS pixels, kept current with a ResizeObserver. Null until first measured. The first
 * value is a ref callback: pass it as `ref`. It follows the element it is attached to, so an element that unmounts and
 * comes back (a chart replaced by "Not available yet", then shown again) is measured afresh rather than keeping the
 * removed one's last size.
 */
export function useElementSize<T extends HTMLElement>() {
  const [element, setElement] = useState<T | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) => (s && s.width === Math.round(width) && s.height === Math.round(height) ? s : { width: Math.round(width), height: Math.round(height) }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return [setElement, size] as const;
}
