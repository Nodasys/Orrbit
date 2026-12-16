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

/** Card that holds the composer: context banners, the input, then a toolbar row. */
export const composerShellClass = cn(
  "orrbit-composer-shell relative flex flex-col rounded-2xl border border-border bg-bg-raised",
  "shadow-[0_12px_32px_-20px_rgb(var(--color-shadow)/0.9)]",
  "transition-[border-color,box-shadow] duration-200 ease-out",
  "focus-within:border-brand/45 focus-within:shadow-[0_0_0_3px_rgb(var(--color-brand)/0.12),0_12px_32px_-20px_rgb(var(--color-shadow)/0.9)]",
);

/** Grows with its content up to a cap, then scrolls. */
export const composerInputClass = cn(
  "orrbit-composer-input block max-h-[40vh] min-h-[1.5rem] w-full resize-none appearance-none border-0 bg-transparent",
  "[field-sizing:content] overflow-y-auto",
  "text-[14.5px] leading-6 text-content placeholder:text-content-faint",
  "shadow-none outline-none ring-0",
  "focus:border-0 focus:outline-none focus:ring-0 focus-visible:outline-none",
);

export const composerSendButtonClass = cn(
  "composer-send-btn inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-xl text-sm font-medium",
  "transition-[background-color,color,transform,box-shadow] duration-200 ease-out active:scale-95",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg-raised",
  "enabled:bg-brand enabled:text-brand-fg enabled:shadow-[0_4px_14px_-4px_rgb(var(--color-brand)/0.6)] enabled:hover:bg-brand-hover",
  "disabled:bg-bg-hover disabled:text-content-faint",
);
