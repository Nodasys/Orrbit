export class MockOnlyTransport {
  constructor(endpoint = "mock://e2ee-spike") {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== "mock:") {
      throw new Error("Spike transport must use a mock:// endpoint");
    }
    this.endpoint = parsed.href;
    this.queue = [];
  }

  send(envelope) {
    this.queue.push(structuredClone(envelope));
  }

  receive() {
    return this.queue.shift() ?? null;
  }
}
