import { forwardRef, type InputHTMLAttributes, useId } from "react";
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
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = error ? `${inputId}-error` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-content-muted">
          {label}
        </label>
      )}
      <input
        id={inputId}
        ref={ref}
        className={cn(fieldClass, error && fieldErrorClass, className)}
        aria-describedby={errorId}
        aria-invalid={Boolean(error)}
        {...props}
      />
      {error && (
        <span id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </div>
  );
});
