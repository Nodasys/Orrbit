import { useEffect } from "react";
import { useDmStore } from "../../store/dm.js";
import { DmConversationList } from "./DmConversationList.js";
import { DmConversationView } from "./DmConversationView.js";

export function DmShell() {
  const loadConversations = useDmStore((s) => s.loadConversations);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <DmConversationList />
      <DmConversationView />
    </div>
  );
}
