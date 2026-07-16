import { useEffect } from "react";
import { isFileDrag } from "../lib/file-drag.js";

/**
 * Prevent the Electron/Chromium window from navigating when files are dragged
 * over the app. Without this, dropEffect stays "none" (blocked cursor).
 */
export function usePreventWindowFileNavigation(): void {
  useEffect(() => {
    const block = (event: DragEvent) => {
      if (!isFileDrag(event)) return;
      event.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);
}
