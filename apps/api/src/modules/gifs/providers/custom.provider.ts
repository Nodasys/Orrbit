import { emptyGifResult, type GifProvider, type GifSearchOptions } from "./types.js";

export class CustomGifProvider implements GifProvider {
  readonly name = "custom" as const;

  private unavailable() {
    return emptyGifResult("custom", {
      gifsEnabled: true,
      uploadsEnabled: true,
      externalConfigured: false,
      externalOperational: false,
      message: "Custom GIF provider is not configured",
    });
  }

  search() {
    return Promise.resolve(this.unavailable());
  }

  trending() {
    return Promise.resolve(this.unavailable());
  }

  getById() {
    return Promise.resolve(null);
  }

  healthCheck() {
    return Promise.resolve({ available: false, reason: "not_configured" });
  }
}
