import type { CommandDefinition } from "./types.js";

const commands = new Map<string, CommandDefinition>();

export function registerCommand(definition: CommandDefinition): void {
  if (commands.has(definition.id)) {
    throw new Error(`Duplicate command id: ${definition.id}`);
  }
  commands.set(definition.id, definition);
}

export function registerCommands(definitions: CommandDefinition[]): void {
  for (const definition of definitions) registerCommand(definition);
}

export function unregisterCommand(id: string): void {
  commands.delete(id);
}

export function getCommand(id: string): CommandDefinition | undefined {
  return commands.get(id);
}

export function listCommands(): CommandDefinition[] {
  return [...commands.values()];
}

export function clearCommands(): void {
  commands.clear();
}

export function requireCommand(id: string): CommandDefinition {
  const command = commands.get(id);
  if (!command) throw new Error(`Unknown command: ${id}`);
  return command;
}
