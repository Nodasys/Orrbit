import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { connectionManager } from "../lib/connection-manager.js";
import { outbox } from "../lib/outbox.js";
import { useSettingsStore } from "../store/settings.js";

export function AccessibilityAnnouncer() {
  const { t } = useTranslation();
  const announceConnection = useSettingsStore(
    (state) => state.machine?.announceConnectionChanges ?? true,
  );
  const announceMessages = useSettingsStore(
    (state) => state.machine?.announceNewMessages ?? false,
  );
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  const lastPhase = useRef(connectionManager.getState().phase);
  const lastMessageAnnouncementAt = useRef(0);

  useEffect(
    () =>
      connectionManager.subscribe((snapshot) => {
        if (!announceConnection || snapshot.phase === lastPhase.current) return;
        lastPhase.current = snapshot.phase;
        setPolite(
          t("desktopSystems.accessibility.connectionAnnouncement", {
            state: snapshot.phase,
          }),
        );
      }),
    [announceConnection, t],
  );

  useEffect(
    () =>
      outbox.subscribe((event) => {
        if (event.type === "changed" && event.record.state === "failed") {
          setAssertive(t("desktopSystems.accessibility.sendFailed"));
        } else if (event.type === "sent") {
          setPolite(t("desktopSystems.accessibility.messageSent"));
        }
      }),
    [t],
  );

  useEffect(() => {
    void window.orrbit.recovery.get().then((status) => {
      if (status.safeMode) setPolite(t("desktopSystems.accessibility.safeModeAnnouncement"));
    });
    return window.orrbit.updates?.onEvent((event) => {
      if (event.type === "update-ready") {
        setPolite(t("desktopSystems.accessibility.updateReady"));
      }
    });
  }, [t]);

  useEffect(() => {
    if (!announceMessages) return;
    const announce = () => {
      if (Date.now() - lastMessageAnnouncementAt.current < 2_000) return;
      lastMessageAnnouncementAt.current = Date.now();
      setPolite(t("desktopSystems.accessibility.newMessage"));
    };
    window.addEventListener("orrbit:new-message-notification", announce);
    return () => window.removeEventListener("orrbit:new-message-notification", announce);
  }, [announceMessages, t]);

  return (
    <>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {polite}
      </p>
      <p className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">
        {assertive}
      </p>
    </>
  );
}
