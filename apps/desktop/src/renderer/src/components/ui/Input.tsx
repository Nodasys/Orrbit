import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, className, id, ...props },
  ref,
) {
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-xs font-medium text-content-muted">
          {label}
        </label>
      )}
      <input
        id={id}
        ref={ref}
        className={cn(
          "h-10 rounded-md border border-border bg-bg-raised px-3 text-sm text-content",
          "placeholder:text-content-faint focus:outline-none focus:border-brand focus:ring-1 focus:ring-brand",
          error && "border-danger focus:border-danger focus:ring-danger",
          className,
        )}
        {...props}
      />
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
});
