export class E2eeProtocolUnavailableError extends Error {
  readonly code = "E2EE_NOT_AVAILABLE";

  constructor() {
    super("No reviewed E2EE protocol implementation is installed.");
    this.name = "E2eeProtocolUnavailableError";
  }
}

/**
 * Trusted-boundary contract only. It deliberately contains no raw primitive,
 * private-key export, or arbitrary encrypt/decrypt operation.
 */
export class E2eeProtocolAdapter {
  initializeCryptographicDevice(): never {
    throw new E2eeProtocolUnavailableError();
  }

  createOutboundConversationEnvelope(_input: {
    conversationId: string;
    senderDeviceId: string;
    recipientDeviceIds: readonly string[];
    deviceDirectoryVersion: string;
  }): never {
    throw new E2eeProtocolUnavailableError();
  }

  processInboundConversationEnvelope(_input: {
    conversationId: string;
    recipientDeviceId: string;
    envelopeId: string;
  }): never {
    throw new E2eeProtocolUnavailableError();
  }

  createEncryptedBackup(): never {
    throw new E2eeProtocolUnavailableError();
  }
}
