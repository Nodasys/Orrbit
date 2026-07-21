type DismissHandler = () => boolean;

const stack: DismissHandler[] = [];

/** Register a dismiss handler (Escape). Returns unregister. Highest = last pushed. */
export function pushDismissHandler(handler: DismissHandler): () => void {
  stack.push(handler);
  return () => {
    const index = stack.lastIndexOf(handler);
    if (index >= 0) stack.splice(index, 1);
  };
}

/** Try dismiss from top of stack. Returns true if something handled Escape. */
export function runDismissStack(): boolean {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]!()) return true;
  }
  return false;
}
