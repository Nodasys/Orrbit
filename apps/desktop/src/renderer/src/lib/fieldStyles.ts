import { cn } from "./cn.js";

export const fieldBaseClass = cn(
  "rounded-md border border-border bg-bg-raised text-sm text-content",
  "px-3.5 py-2.5 placeholder:text-content-faint",
);

export const fieldFocusClass =
  "outline-none focus:outline-none focus:ring-1 focus:ring-brand focus:border-border";

export const fieldClass = cn(fieldBaseClass, fieldFocusClass, "orrbit-field h-10");

export const textareaClass = cn(
  fieldBaseClass,
  fieldFocusClass,
  "orrbit-field min-h-[5.5rem] resize-y py-3 leading-5",
);

export const selectFieldClass = cn(
  fieldBaseClass,
  fieldFocusClass,
  "orrbit-field h-10 appearance-none pr-9",
);

export const fieldErrorClass = "border-danger focus:ring-danger";

export const composerShellClass = cn(
  "orrbit-composer-shell flex min-h-[2.75rem] items-center gap-2 rounded-lg border border-border bg-bg-raised px-3.5",
  "transition-[border-color] focus-within:border-brand",
);

export const composerInputClass = cn(
  "orrbit-composer-input min-h-[1.375rem] w-full flex-1 resize-none appearance-none border-0 bg-transparent py-2",
  "text-sm leading-5 text-content placeholder:text-content-faint",
  "shadow-none outline-none ring-0",
  "focus:border-0 focus:outline-none focus:ring-0 focus-visible:outline-none",
);

export const composerSendButtonClass = cn(
  "composer-send-btn shrink-0 self-center rounded-md bg-brand px-3 py-1.5 text-sm font-medium leading-none text-brand-fg",
  "transition-colors hover:bg-brand-hover disabled:opacity-40",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg-raised",
);
