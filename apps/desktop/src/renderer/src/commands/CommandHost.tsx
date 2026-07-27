import { useEffect } from "react";
import { ensureAppCommandsRegistered } from "./register-app-commands.js";
import { startCommandListener } from "./listener.js";
import { CommandPalette } from "./CommandPalette.js";
import { useUiStore } from "../store/ui.js";
import { useNavigationHistoryStore } from "./navigation-history.js";
import { useCommandPaletteStore } from "./palette-store.js";

/**
 * Mounts the centralized command system once for the authenticated app shell.
 */
export function CommandHost() {
  useEffect(() => {
    ensureAppCommandsRegistered();
    const stopCommands = startCommandListener();
    const stopGlobal = window.orrbit.globalShortcut.onOpenPalette(() =>
      useCommandPaletteStore.getState().openPalette(),
    );
    return () => {
      stopGlobal();
      stopCommands();
    };
  }, []);

  useEffect(() => {
    return useUiStore.subscribe((state, prev) => {
      if (
        state.activeSelection === prev.activeSelection &&
        state.activeView === prev.activeView
      ) {
        return;
      }
      if (!state.activeSelection) return;
      useNavigationHistoryStore.getState().push({
        selection: state.activeSelection,
        view: state.activeView === "dm" ? "dm" : "workspace",
      });
    });
  }, []);

  return <CommandPalette />;
}
