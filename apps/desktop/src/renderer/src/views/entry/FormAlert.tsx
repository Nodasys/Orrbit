interface FormAlertProps {
  message: string;
  tone?: "danger" | "success" | "info";
}

export function FormAlert({ message, tone = "danger" }: FormAlertProps) {
  const className =
    tone === "success"
      ? "border-success/30 bg-success/10 text-success"
      : tone === "info"
        ? "border-accent/30 bg-accent/10 text-content"
        : "border-danger/30 bg-danger/10 text-danger";
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      aria-live="polite"
      className={`rounded-lg border px-3 py-2.5 text-sm ${className}`}
    >
      {message}
    </p>
  );
}
