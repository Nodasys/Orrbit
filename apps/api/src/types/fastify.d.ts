import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    /** Populated by the authenticate middleware for protected routes. */
    authUser?: {
      id: string;
      email: string;
      sessionId?: string;
    };
  }
}
