import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "../../lib/cn.js";
import { fieldClass, fieldErrorClass } from "../../lib/fieldStyles.js";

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
        className={cn(fieldClass, error && fieldErrorClass, className)}
        {...props}
      />
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
});
