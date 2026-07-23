import { useEffect, useRef, useState } from "react";
import { useDmStore } from "../../store/dm.js";
import { DmConversationList } from "./DmConversationList.js";
import { DmConversationView } from "./DmConversationView.js";
import { GlobalUserSearchModal } from "./GlobalUserSearchModal.js";

export function DmShell() {
  const loadConversations = useDmStore((s) => s.loadConversations);
  const [searchOpen, setSearchOpen] = useState(false);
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
        />
        <DmConversationView />
      </div>
      {searchOpen && <GlobalUserSearchModal onClose={closeSearch} />}
    </>
  );
}
