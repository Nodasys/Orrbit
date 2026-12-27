import { useEffect, useRef } from "react";
import { cn } from "../../lib/cn.js";
import { useDmStore } from "../../store/dm.js";
import { useUiStore } from "../../store/ui.js";
import { MobileBackBar } from "../layout/MobileBackBar.js";
import { CreateGroupModal } from "./CreateGroupModal.js";
import { DmConversationList } from "./DmConversationList.js";
import { DmConversationView } from "./DmConversationView.js";
import { GlobalUserSearchModal } from "./GlobalUserSearchModal.js";

export function DmShell() {
  const loadConversations = useDmStore((s) => s.loadConversations);
  const searchOpen = useUiStore((s) => s.dmSearchOpen);
  const setSearchOpen = useUiStore((s) => s.setDmSearchOpen);
  const createGroupOpen = useUiStore((s) => s.dmCreateGroupOpen);
  const setCreateGroupOpen = useUiStore((s) => s.setDmCreateGroupOpen);
  const addContactButton = useRef<HTMLButtonElement | null>(null);
  const mobileMain = useUiStore((s) => s.mobilePane === "main");

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const closeSearch = () => {
    setSearchOpen(false);
    window.setTimeout(() => addContactButton.current?.focus(), 0);
  };

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1">
        {/* Phones and narrow windows: the list, or the open conversation. */}
        <div
          className={cn(
            "mobile-pane flex min-h-0",
            mobileMain ? "max-md:hidden" : "max-md:min-w-0 max-md:flex-1",
          )}
        >
          <DmConversationList
            addContactButtonRef={addContactButton}
            onAddContact={() => setSearchOpen(true)}
            onCreateGroup={() => setCreateGroupOpen(true)}
          />
        </div>
        <div
          className={cn(
            "mobile-overlay-panels relative flex min-h-0 min-w-0 flex-1 flex-col",
            !mobileMain && "max-md:hidden",
          )}
        >
          {mobileMain && <MobileBackBar />}
          <DmConversationView />
        </div>
      </div>
      {searchOpen && <GlobalUserSearchModal onClose={closeSearch} />}
      {createGroupOpen && <CreateGroupModal onClose={() => setCreateGroupOpen(false)} />}
    </>
  );
}
