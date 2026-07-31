import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { io as createClient, type Socket } from "socket.io-client";
import { SOCKET_EVENTS, type DmMessageDTO, type NotificationDTO } from "@orrbit/shared";
import { buildApp } from "../../app.js";
import { prisma } from "../../lib/prisma.js";
import { signAccessToken } from "../../lib/tokens.js";
import { initSocketServer } from "../../websocket/index.js";
import { resolveOrCreateDirect } from "./conversation.service.js";
import { markDmRead } from "./read.service.js";

function nextEvent<T>(socket: Socket, event: string, timeoutMs = 8_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, handler);
  });
}

function connectClient(url: string, user: { id: string; email: string }): Promise<Socket> {
  const socket = createClient(url, {
    autoConnect: false,
    transports: ["websocket"],
    reconnection: false,
    auth: { token: signAccessToken({ sub: user.id, email: user.email }) },
  });
  const connected = nextEvent(socket, "connect");
  socket.connect();
  return connected.then(() => socket);
}

function sendDm(socket: Socket, conversationId: string, content: string): Promise<DmMessageDTO> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out sending DM")), 8_000);
    socket.emit(
      SOCKET_EVENTS.DM_MESSAGE_SEND,
      { conversationId, content, clientMessageId: randomUUID() },
      (result: { ok: boolean; message?: DmMessageDTO; error?: string }) => {
        clearTimeout(timer);
        if (result.ok && result.message) resolve(result.message);
        else reject(new Error(result.error ?? "DM send failed"));
      },
    );
  });
}

function joinDm(socket: Socket, conversationId: string): Promise<void> {
  const deadline = Date.now() + 8_000;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (Date.now() >= deadline) {
        reject(new Error("Timed out joining DM room"));
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        setTimeout(attempt, 50);
      }, 500);
      socket.emit(SOCKET_EVENTS.DM_JOIN, { conversationId }, (result: { ok?: boolean }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (result.ok) resolve();
        else setTimeout(attempt, 50);
      });
    };
    attempt();
  });
}

test("two authenticated WebSocket clients receive live DMs and resume after reconnect", {
  timeout: 30_000,
}, async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const alice = await prisma.user.create({
    data: {
      email: `realtime-alice-${suffix}@example.invalid`,
      username: `realtime_alice_${suffix}`,
      usernameNormalized: `realtime_alice_${suffix}`,
      passwordHash: "integration-test-only",
    },
  });
  const bob = await prisma.user.create({
    data: {
      email: `realtime-bob-${suffix}@example.invalid`,
      username: `realtime_bob_${suffix}`,
      usernameNormalized: `realtime_bob_${suffix}`,
      passwordHash: "integration-test-only",
    },
  });
  const workspace = await prisma.workspace.create({
    data: {
      name: "Realtime DM integration",
      slug: `realtime-dm-${suffix}`,
      ownerId: alice.id,
      members: {
        create: [
          { userId: alice.id, role: "owner" },
          { userId: bob.id, role: "member" },
        ],
      },
    },
  });
  const conversation = await resolveOrCreateDirect(alice.id, {
    userId: bob.id,
  });
  await prisma.dmMember.updateMany({
    where: { conversationId: conversation.id },
    data: { acceptedAt: new Date() },
  });

  const app = await buildApp();
  await app.ready();
  const io = initSocketServer(app.server);
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  let aliceSocket: Socket | null = null;
  let bobSocket: Socket | null = null;

  try {
    [aliceSocket, bobSocket] = await Promise.all([
      connectClient(address, alice),
      connectClient(address, bob),
    ]);

    await Promise.all([joinDm(aliceSocket, conversation.id), joinDm(bobSocket, conversation.id)]);

    const bobMessage = nextEvent<DmMessageDTO>(bobSocket, SOCKET_EVENTS.DM_MESSAGE_CREATED);
    const bobNotification = nextEvent<NotificationDTO>(
      bobSocket,
      SOCKET_EVENTS.NOTIFICATION_CREATED,
    );
    const first = await sendDm(aliceSocket, conversation.id, "first realtime message");
    assert.equal((await bobMessage).id, first.id);
    assert.equal((await bobNotification).messageId, first.id);
    assert.equal(await prisma.dmMessage.count({ where: { id: first.id } }), 1);

    const aliceReply = nextEvent<DmMessageDTO>(aliceSocket, SOCKET_EVENTS.DM_MESSAGE_CREATED);
    const reply = await sendDm(bobSocket, conversation.id, "realtime reply");
    assert.equal((await aliceReply).id, reply.id);

    bobSocket.disconnect();
    bobSocket = await connectClient(address, bob);
    const afterReconnect = nextEvent<DmMessageDTO>(bobSocket, SOCKET_EVENTS.DM_MESSAGE_CREATED);
    const third = await sendDm(aliceSocket, conversation.id, "after reconnect");
    assert.equal((await afterReconnect).id, third.id);

    const unread = await prisma.dmMember.findUniqueOrThrow({
      where: {
        conversationId_userId: {
          conversationId: conversation.id,
          userId: bob.id,
        },
      },
    });
    assert.ok(unread.unreadCount > 0);
    await markDmRead(bob.id, conversation.id, third.id);
    const read = await prisma.dmMember.findUniqueOrThrow({
      where: {
        conversationId_userId: {
          conversationId: conversation.id,
          userId: bob.id,
        },
      },
    });
    assert.equal(read.unreadCount, 0);
  } finally {
    aliceSocket?.disconnect();
    bobSocket?.disconnect();
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await app.close();
    await prisma.dmConversation.delete({ where: { id: conversation.id } }).catch(() => undefined);
    await prisma.notification.deleteMany({
      where: { userId: { in: [alice.id, bob.id] } },
    });
    await prisma.workspace.delete({ where: { id: workspace.id } });
    await prisma.user.deleteMany({
      where: { id: { in: [alice.id, bob.id] } },
    });
  }
});
