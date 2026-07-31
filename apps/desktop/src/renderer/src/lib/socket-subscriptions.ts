export class DmRoomSubscriptions {
  private readonly conversationIds = new Set<string>();

  join(conversationId: string): boolean {
    const previousSize = this.conversationIds.size;
    this.conversationIds.add(conversationId);
    return this.conversationIds.size !== previousSize;
  }

  leave(conversationId: string): boolean {
    return this.conversationIds.delete(conversationId);
  }

  clear(): void {
    this.conversationIds.clear();
  }

  list(): string[] {
    return [...this.conversationIds];
  }
}
