import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Tracks whether an element intersects the viewport.
 * Used to pause GIF/video decode work for off-screen rows.
 */
export function useInViewport<T extends Element>(
  rootMargin = "120px",
): [RefObject<T>, boolean] {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        setInView(Boolean(entry?.isIntersecting));
      },
      { root: null, rootMargin, threshold: 0.01 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [rootMargin]);

  return [ref as RefObject<T>, inView];
}
