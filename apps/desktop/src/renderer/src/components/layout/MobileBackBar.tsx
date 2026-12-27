import { useTranslation } from "react-i18next";
import { useUiStore } from "../../store/ui.js";
import { Icon } from "../ui/Icons.js";

/** Phones and narrow windows: back from what is open to the lists. Hidden when wider. */
export function MobileBackBar() {
  const { t } = useTranslation();
  const setMobilePane = useUiStore((s) => s.setMobilePane);
  return (
    <div className="flex h-11 shrink-0 items-center border-b border-border-subtle bg-bg-raised px-2 md:hidden">
      <button
        type="button"
        onClick={() => setMobilePane("list")}
        className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm font-medium text-content-muted hover:bg-bg-hover hover:text-content"
      >
        <Icon name="chevron" size={18} className="-scale-x-100" />
        {t("common.back")}
      </button>
    </div>
  );
}
