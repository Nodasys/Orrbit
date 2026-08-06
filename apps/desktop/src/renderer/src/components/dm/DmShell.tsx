import { useEffect, useRef } from "react";
import { useDmStore } from "../../store/dm.js";
import { useUiStore } from "../../store/ui.js";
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
        <DmConversationList
          addContactButtonRef={addContactButton}
          onAddContact={() => setSearchOpen(true)}
          onCreateGroup={() => setCreateGroupOpen(true)}
        />
        <DmConversationView />
      </div>
      {searchOpen && <GlobalUserSearchModal onClose={closeSearch} />}
      {createGroupOpen && <CreateGroupModal onClose={() => setCreateGroupOpen(false)} />}
    </>
  );
}
