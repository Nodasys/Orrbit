import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import {
  ConversationKind,
  ConversationPriority,
  ConversationSource,
  ConversationStatus,
  PrismaClient,
  WorkspaceRole,
} from "@prisma/client";
import argon2 from "argon2";
import { toEncryptedMessageFields } from "../src/lib/message-crypto.js";

function encryptedMessage(content: string) {
  return toEncryptedMessageFields(content);
}

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, "../../../.env") });

const prisma = new PrismaClient();
const DEFAULT_PASSWORD = "Password123!";

const ids = {
  settingsAudit: "30000000-0000-4000-8000-000000000001",
  conversations: [
    "10000000-0000-4000-8000-000000000001",
    "10000000-0000-4000-8000-000000000002",
    "10000000-0000-4000-8000-000000000003",
    "10000000-0000-4000-8000-000000000004",
    "10000000-0000-4000-8000-000000000005",
    "10000000-0000-4000-8000-000000000006",
    "10000000-0000-4000-8000-000000000007",
  ],
  messages: [
    "20000000-0000-4000-8000-000000000001",
    "20000000-0000-4000-8000-000000000002",
    "20000000-0000-4000-8000-000000000003",
    "20000000-0000-4000-8000-000000000004",
    "20000000-0000-4000-8000-000000000005",
    "20000000-0000-4000-8000-000000000006",
    "20000000-0000-4000-8000-000000000007",
    "20000000-0000-4000-8000-000000000008",
    "20000000-0000-4000-8000-000000000009",
    "20000000-0000-4000-8000-000000000010",
    "20000000-0000-4000-8000-000000000011",
    "20000000-0000-4000-8000-000000000012",
    "20000000-0000-4000-8000-000000000013",
    "20000000-0000-4000-8000-000000000014",
  ],
} as const;

async function upsertUser(
  passwordHash: string,
  data: {
    email: string;
    displayName: string;
    username: string;
    jobTitle: string;
    phone: string;
    company: string;
    location: string;
  },
) {
  const usernameNormalized = data.username.trim().toLowerCase();
  return prisma.user.upsert({
    where: { email: data.email },
    update: {
      usernameNormalized,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash,
    },
    create: {
      ...data,
      usernameNormalized,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      passwordHash,
    },
  });
}

async function main() {
  const email = process.env.SEED_USER_EMAIL ?? "demo@nodasys.com";
  const password = process.env.SEED_USER_PASSWORD ?? DEFAULT_PASSWORD;
  const displayName = process.env.SEED_USER_NAME ?? "Demo User";
  const passwordHash = await argon2.hash(password);
  const teammateHash = await argon2.hash(DEFAULT_PASSWORD);

  const [user, alex, maya, jordan, priya] = await Promise.all([
    upsertUser(passwordHash, {
      email,
      displayName,
      username: "demo",
      jobTitle: "Operations Lead",
      phone: "+33 1 84 80 20 10",
      company: "Nodasys",
      location: "Paris, France",
    }),
    upsertUser(teammateHash, {
      email: "alex@nodasys.com",
      displayName: "Alex Martin",
      username: "alex.martin",
      jobTitle: "Senior Support Engineer",
      phone: "+33 1 84 80 20 11",
      company: "Nodasys",
      location: "Lyon, France",
    }),
    upsertUser(teammateHash, {
      email: "maya@nodasys.com",
      displayName: "Maya Chen",
      username: "maya.chen",
      jobTitle: "Backend Engineer",
      phone: "+33 1 84 80 20 12",
      company: "Nodasys",
      location: "Paris, France",
    }),
    upsertUser(teammateHash, {
      email: "jordan@nodasys.com",
      displayName: "Jordan Silva",
      username: "jordan.silva",
      jobTitle: "Customer Support Specialist",
      phone: "+33 1 84 80 20 13",
      company: "Nodasys",
      location: "Remote",
    }),
    upsertUser(teammateHash, {
      email: "priya@nodasys.com",
      displayName: "Priya Raman",
      username: "priya.raman",
      jobTitle: "Billing Operations",
      phone: "+33 1 84 80 20 14",
      company: "Nodasys",
      location: "London, UK",
    }),
  ]);
  const users = [user, alex, maya, jordan, priya];

  await Promise.all([
    prisma.user.update({
      where: { id: user.id },
      data: { presenceStatus: "online", presenceStatusUpdatedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: alex.id },
      data: { presenceStatus: "away", presenceStatusUpdatedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: maya.id },
      data: { presenceStatus: "do_not_disturb", presenceStatusUpdatedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: jordan.id },
      data: { presenceStatus: "online", presenceStatusUpdatedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: priya.id },
      data: { presenceStatus: "invisible", presenceStatusUpdatedAt: new Date() },
    }),
  ]);

  const workspace = await prisma.workspace.upsert({
    where: { slug: "nodasys" },
    update: {},
    create: {
      name: "Nodasys",
      slug: "nodasys",
      description: "Internal collaboration space for the Nodasys team.",
      ownerId: user.id,
    },
  });

  for (const [index, member] of users.entries()) {
    await prisma.workspaceMember.upsert({
      where: {
        workspaceId_userId: { workspaceId: workspace.id, userId: member.id },
      },
      update: {},
      create: {
        workspaceId: workspace.id,
        userId: member.id,
        role: index === 0 ? WorkspaceRole.owner : WorkspaceRole.member,
      },
    });
  }

  const demoProfile = await prisma.user.findUnique({
    where: { id: user.id },
    select: { biography: true },
  });
  if (!demoProfile?.biography) {
    await prisma.user.update({
      where: { id: user.id },
      data: {
        biography: "Keeping the Nodasys team connected and moving.",
        timeZone: "Europe/Paris",
        websiteUrl: "https://nodasys.com",
        socialLinks: ["https://github.com/nodasys"],
      },
    });
  }

  await prisma.userPreference.upsert({
    where: { userId: user.id },
    update: {},
    create: {
      userId: user.id,
      version: 1,
      preferences: {
        appearance: { theme: "dark", accentColor: "#f97316", density: "comfortable" },
        accessibility: { reducedMotion: false, highContrast: false },
        locale: { language: "en", timeZone: "Europe/Paris" },
      },
    },
  });

  await prisma.notificationPreference.upsert({
    where: { userId: user.id },
    update: {},
    create: {
      userId: user.id,
      preferences: {
        desktop: true,
        browser: false,
        mentionsOnly: false,
        directMessages: true,
        groupMessages: true,
        workspace: true,
        calls: true,
        eventReminders: true,
        preview: true,
        durationSeconds: 5,
        doNotDisturb: null,
        workspaceOverrides: {},
        channelOverrides: {},
      },
    },
  });

  const supportRole = await prisma.workspaceRoleDefinition.upsert({
    where: {
      workspaceId_name: { workspaceId: workspace.id, name: "Support Lead" },
    },
    update: {
      color: "#f97316",
      sortOrder: 10,
      permissions: { "audit.view": true },
    },
    create: {
      workspaceId: workspace.id,
      name: "Support Lead",
      color: "#f97316",
      sortOrder: 10,
      permissions: { "audit.view": true },
    },
  });
  await prisma.workspaceMember.update({
    where: {
      workspaceId_userId: { workspaceId: workspace.id, userId: alex.id },
    },
    data: { customRoleId: supportRole.id },
  });

  await prisma.auditEvent.upsert({
    where: { id: ids.settingsAudit },
    update: {},
    create: {
      id: ids.settingsAudit,
      actorId: user.id,
      workspaceId: workspace.id,
      action: "workspace.seeded",
      targetType: "workspace",
      targetId: workspace.id,
      metadata: { source: "idempotent-seed" },
    },
  });

  const channelSeeds = [
    {
      name: "general",
      topic: "Company-wide announcements and chatter",
      type: "public" as const,
    },
    {
      name: "engineering",
      topic: "Dev discussions and deploys",
      type: "public" as const,
    },
    {
      name: "random",
      topic: "Off-topic and watercooler",
      type: "public" as const,
    },
    {
      name: "leadership",
      topic: "Private leadership channel",
      type: "private" as const,
    },
  ];
  const channels = new Map<string, { id: string; name: string }>();
  for (const seed of channelSeeds) {
    const channel = await prisma.channel.upsert({
      where: {
        workspaceId_name: { workspaceId: workspace.id, name: seed.name },
      },
      update: {},
      create: {
        workspaceId: workspace.id,
        name: seed.name,
        topic: seed.topic,
        type: seed.type,
        createdById: user.id,
      },
    });
    channels.set(channel.name, channel);
    const channelUsers = seed.type === "private" ? [user] : users;
    for (const member of channelUsers) {
      await prisma.channelMember.upsert({
        where: {
          channelId_userId: { channelId: channel.id, userId: member.id },
        },
        update: {},
        create: { channelId: channel.id, userId: member.id },
      });
    }
  }

  const general = channels.get("general");
  if (general) {
    const existing = await prisma.message.count({
      where: { channelId: general.id },
    });
    if (existing === 0) {
      const base = Date.now() - 3 * 60_000;
      await prisma.message.createMany({
        data: [
          {
            channelId: general.id,
            authorId: user.id,
            ...encryptedMessage("Welcome to Orrbit! This is the #general channel."),
            createdAt: new Date(base),
          },
          {
            channelId: general.id,
            authorId: alex.id,
            ...encryptedMessage("Hi everyone, excited to be here."),
            createdAt: new Date(base + 60_000),
          },
          {
            channelId: general.id,
            authorId: user.id,
            ...encryptedMessage("Feel free to create new channels for your teams."),
            createdAt: new Date(base + 120_000),
          },
        ],
      });
    }
  }

  const teamSeeds = [
    {
      name: "Technical Support",
      description: "Front-line product and customer support",
      colorKey: "blue",
      members: [alex, jordan],
    },
    {
      name: "Engineering",
      description: "Product and platform engineering",
      colorKey: "purple",
      members: [maya, alex],
    },
    {
      name: "Billing",
      description: "Invoices, subscriptions, and payment operations",
      colorKey: "green",
      members: [priya],
    },
  ];
  const teams = new Map<string, { id: string }>();
  for (const seed of teamSeeds) {
    const team = await prisma.team.upsert({
      where: {
        workspaceId_name: { workspaceId: workspace.id, name: seed.name },
      },
      update: {},
      create: {
        workspaceId: workspace.id,
        name: seed.name,
        description: seed.description,
        colorKey: seed.colorKey,
      },
    });
    teams.set(team.name, team);
    for (const member of seed.members) {
      await prisma.teamMember.upsert({
        where: { teamId_userId: { teamId: team.id, userId: member.id } },
        update: {},
        create: { teamId: team.id, userId: member.id },
      });
    }
  }

  const labelSeeds = [
    ["bug", "red"],
    ["login-issue", "orange"],
    ["escalation", "pink"],
    ["how-to", "cyan"],
    ["api", "purple"],
    ["internal", "slate"],
    ["billing", "green"],
  ] as const;
  const labels = new Map<string, { id: string }>();
  for (const [name, colorKey] of labelSeeds) {
    const label = await prisma.label.upsert({
      where: {
        workspaceId_name: { workspaceId: workspace.id, name },
      },
      update: {},
      create: { workspaceId: workspace.id, name, colorKey },
    });
    labels.set(label.name, label);
  }

  const folderNames = [
    "Technical support",
    "API & integrations",
    "Login & access",
    "Escalations",
    "Billing",
    "Open bugs",
  ];
  const folders = new Map<string, { id: string }>();
  for (const [sortOrder, name] of folderNames.entries()) {
    const folder = await prisma.folder.upsert({
      where: {
        workspaceId_name: { workspaceId: workspace.id, name },
      },
      update: {},
      create: { workspaceId: workspace.id, name, sortOrder },
    });
    folders.set(folder.name, folder);
  }

  const now = Date.now();
  const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000);
  const conversationSeeds: Array<{
    id: string;
    title: string;
    description: string;
    kind: ConversationKind;
    source: ConversationSource;
    status: ConversationStatus;
    priority: ConversationPriority;
    creatorId: string;
    assignedUserId?: string;
    assignedTeamId?: string;
    folder: string;
    channel?: string;
    labels: string[];
    participants: Array<{ id: string; unreadCount: number }>;
    activityHoursAgo: number;
  }> = [
    {
      id: ids.conversations[0],
      title: "SSO login loop after identity-provider update",
      description:
        "Several users return to the sign-in page after authenticating.",
      kind: ConversationKind.incident,
      source: ConversationSource.email,
      status: ConversationStatus.open,
      priority: ConversationPriority.urgent,
      creatorId: jordan.id,
      assignedUserId: alex.id,
      assignedTeamId: teams.get("Technical Support")!.id,
      folder: "Login & access",
      labels: ["bug", "login-issue", "escalation"],
      participants: [
        { id: jordan.id, unreadCount: 0 },
        { id: alex.id, unreadCount: 2 },
        { id: maya.id, unreadCount: 1 },
      ],
      activityHoursAgo: 0.25,
    },
    {
      id: ids.conversations[1],
      title: "Webhook signatures fail for rotated secrets",
      description: "API consumers report signature failures after rotation.",
      kind: ConversationKind.incident,
      source: ConversationSource.api,
      status: ConversationStatus.pending,
      priority: ConversationPriority.high,
      creatorId: alex.id,
      assignedUserId: maya.id,
      assignedTeamId: teams.get("Engineering")!.id,
      folder: "API & integrations",
      channel: "engineering",
      labels: ["api", "bug"],
      participants: [
        { id: alex.id, unreadCount: 0 },
        { id: maya.id, unreadCount: 0 },
      ],
      activityHoursAgo: 2,
    },
    {
      id: ids.conversations[2],
      title: "Clarify invoice credit for annual plan",
      description: "Finance needs confirmation before issuing the credit.",
      kind: ConversationKind.request,
      source: ConversationSource.email,
      status: ConversationStatus.open,
      priority: ConversationPriority.normal,
      creatorId: priya.id,
      assignedTeamId: teams.get("Billing")!.id,
      folder: "Billing",
      labels: ["billing"],
      participants: [
        { id: priya.id, unreadCount: 0 },
        { id: user.id, unreadCount: 1 },
      ],
      activityHoursAgo: 5,
    },
    {
      id: ids.conversations[3],
      title: "Document staging API rate limits",
      description: "Create a concise guide for integration partners.",
      kind: ConversationKind.project,
      source: ConversationSource.internal,
      status: ConversationStatus.resolved,
      priority: ConversationPriority.low,
      creatorId: maya.id,
      assignedUserId: maya.id,
      assignedTeamId: teams.get("Engineering")!.id,
      folder: "API & integrations",
      labels: ["api", "how-to", "internal"],
      participants: [
        { id: maya.id, unreadCount: 0 },
        { id: alex.id, unreadCount: 0 },
      ],
      activityHoursAgo: 28,
    },
    {
      id: ids.conversations[4],
      title: "Intermittent dashboard timeout",
      description: "The analytics dashboard times out for larger accounts.",
      kind: ConversationKind.support,
      source: ConversationSource.email,
      status: ConversationStatus.open,
      priority: ConversationPriority.high,
      creatorId: jordan.id,
      folder: "Open bugs",
      labels: ["bug"],
      participants: [
        { id: jordan.id, unreadCount: 0 },
        { id: user.id, unreadCount: 3 },
      ],
      activityHoursAgo: 9,
    },
    {
      id: ids.conversations[5],
      title: "Escalation process for weekend incidents",
      description: "Agree on ownership and response expectations.",
      kind: ConversationKind.escalation,
      source: ConversationSource.channel,
      status: ConversationStatus.pending,
      priority: ConversationPriority.normal,
      creatorId: user.id,
      assignedUserId: alex.id,
      folder: "Escalations",
      channel: "leadership",
      labels: ["escalation", "internal"],
      participants: [
        { id: user.id, unreadCount: 0 },
        { id: alex.id, unreadCount: 0 },
      ],
      activityHoursAgo: 18,
    },
    {
      id: ids.conversations[6],
      title: "Reset MFA for locked support account",
      description: "A support account cannot complete MFA recovery.",
      kind: ConversationKind.support,
      source: ConversationSource.internal,
      status: ConversationStatus.archived,
      priority: ConversationPriority.normal,
      creatorId: jordan.id,
      assignedUserId: alex.id,
      assignedTeamId: teams.get("Technical Support")!.id,
      folder: "Technical support",
      labels: ["login-issue", "internal"],
      participants: [
        { id: jordan.id, unreadCount: 0 },
        { id: alex.id, unreadCount: 0 },
      ],
      activityHoursAgo: 72,
    },
  ];

  for (const seed of conversationSeeds) {
    await prisma.conversation.upsert({
      where: { id: seed.id },
      update: {},
      create: {
        id: seed.id,
        workspaceId: workspace.id,
        title: seed.title,
        description: seed.description,
        kind: seed.kind,
        source: seed.source,
        status: seed.status,
        priority: seed.priority,
        createdById: seed.creatorId,
        assignedUserId: seed.assignedUserId,
        assignedTeamId: seed.assignedTeamId,
        folderId: folders.get(seed.folder)!.id,
        channelId: seed.channel ? channels.get(seed.channel)!.id : undefined,
        lastActivityAt: hoursAgo(seed.activityHoursAgo),
        createdAt: hoursAgo(seed.activityHoursAgo + 24),
      },
    });
    for (const participant of seed.participants) {
      await prisma.conversationParticipant.upsert({
        where: {
          conversationId_userId: {
            conversationId: seed.id,
            userId: participant.id,
          },
        },
        update: {},
        create: {
          conversationId: seed.id,
          userId: participant.id,
          unreadCount: participant.unreadCount,
        },
      });
    }
    for (const labelName of seed.labels) {
      await prisma.conversationLabel.upsert({
        where: {
          conversationId_labelId: {
            conversationId: seed.id,
            labelId: labels.get(labelName)!.id,
          },
        },
        update: {},
        create: {
          conversationId: seed.id,
          labelId: labels.get(labelName)!.id,
        },
      });
    }
  }

  const messageSeeds = [
    {
      id: ids.messages[0],
      conversationId: ids.conversations[0],
      authorId: jordan.id,
      type: "reply" as const,
      content:
        "Three people reported the same loop this morning. It started after the IdP metadata refresh.",
      hoursAgo: 3,
    },
    {
      id: ids.messages[1],
      conversationId: ids.conversations[0],
      authorId: alex.id,
      type: "private_note" as const,
      content:
        "I can reproduce this on the EU tenant. @Maya Chen could you check the callback-state validation?",
      hoursAgo: 1.5,
      mentionUserId: maya.id,
    },
    {
      id: ids.messages[2],
      conversationId: ids.conversations[0],
      authorId: maya.id,
      type: "reply" as const,
      content:
        "I found a stale signing key in the auth cache. Preparing a safe cache refresh now.",
      hoursAgo: 0.25,
    },
    {
      id: ids.messages[3],
      conversationId: ids.conversations[1],
      authorId: alex.id,
      type: "reply" as const,
      content:
        "The request body is correct, but signatures created with the newly rotated secret do not match.",
      hoursAgo: 6,
    },
    {
      id: ids.messages[4],
      conversationId: ids.conversations[1],
      authorId: maya.id,
      type: "private_note" as const,
      content:
        "Rotation propagation is eventually consistent. I am adding a dual-secret verification window.",
      hoursAgo: 2,
    },
    {
      id: ids.messages[5],
      conversationId: ids.conversations[2],
      authorId: priya.id,
      type: "reply" as const,
      content:
        "The customer upgraded mid-cycle and expects the unused monthly amount as a credit.",
      hoursAgo: 8,
    },
    {
      id: ids.messages[6],
      conversationId: ids.conversations[2],
      authorId: user.id,
      type: "private_note" as const,
      content:
        "The contract permits a prorated credit. Please document the calculation before approval.",
      hoursAgo: 5,
    },
    {
      id: ids.messages[7],
      conversationId: ids.conversations[3],
      authorId: maya.id,
      type: "reply" as const,
      content:
        "The staging limits and retry guidance are now documented in the integration handbook.",
      hoursAgo: 30,
    },
    {
      id: ids.messages[8],
      conversationId: ids.conversations[3],
      authorId: alex.id,
      type: "reply" as const,
      content: "Reviewed from the support side. The examples are clear.",
      hoursAgo: 28,
    },
    {
      id: ids.messages[9],
      conversationId: ids.conversations[4],
      authorId: jordan.id,
      type: "reply" as const,
      content:
        "The timeout appears when the report spans more than twelve months.",
      hoursAgo: 12,
    },
    {
      id: ids.messages[10],
      conversationId: ids.conversations[4],
      authorId: user.id,
      type: "private_note" as const,
      content:
        "Unassigned for triage. We should capture a query plan before routing this to Engineering.",
      hoursAgo: 9,
    },
    {
      id: ids.messages[11],
      conversationId: ids.conversations[5],
      authorId: user.id,
      type: "reply" as const,
      content:
        "We need one primary and one backup owner for every weekend rotation.",
      hoursAgo: 20,
    },
    {
      id: ids.messages[12],
      conversationId: ids.conversations[5],
      authorId: alex.id,
      type: "private_note" as const,
      content:
        "Support can own intake if Engineering confirms a fifteen-minute escalation acknowledgement.",
      hoursAgo: 18,
    },
    {
      id: ids.messages[13],
      conversationId: ids.conversations[6],
      authorId: alex.id,
      type: "reply" as const,
      content:
        "MFA was reset after identity verification. The account owner confirmed access.",
      hoursAgo: 72,
    },
  ];

  for (const message of messageSeeds) {
    await prisma.conversationMessage.upsert({
      where: { id: message.id },
      update: {},
      create: {
        id: message.id,
        conversationId: message.conversationId,
        authorId: message.authorId,
        type: message.type,
        ...encryptedMessage(message.content),
        createdAt: hoursAgo(message.hoursAgo),
      },
    });
    if (message.mentionUserId) {
      await prisma.conversationMention.upsert({
        where: {
          messageId_userId: {
            messageId: message.id,
            userId: message.mentionUserId,
          },
        },
        update: {},
        create: {
          conversationId: message.conversationId,
          messageId: message.id,
          userId: message.mentionUserId,
        },
      });
    }
  }

  const [
    teamCount,
    labelCount,
    folderCount,
    conversationCount,
    messageCount,
    channelMessageCount,
  ] = await Promise.all([
      prisma.team.count({ where: { workspaceId: workspace.id } }),
      prisma.label.count({ where: { workspaceId: workspace.id } }),
      prisma.folder.count({ where: { workspaceId: workspace.id } }),
      prisma.conversation.count({ where: { workspaceId: workspace.id } }),
      prisma.conversationMessage.count({
        where: { id: { in: [...ids.messages] } },
      }),
      prisma.message.count({
        where: { channelId: general?.id ?? "" },
      }),
    ]);

  console.log("Seed complete:");
  console.log(`  User:          ${email} / ${password}`);
  console.log(`  Workspace:     ${workspace.name} (${workspace.slug})`);
  console.log(`  Users:         ${users.length}`);
  console.log(`  Channels:      ${[...channels.keys()].join(", ")}`);
  console.log(`  Teams:         ${[...teams.keys()].join(", ")}`);
  console.log(
    `  Workflow data: ${teamCount} teams, ${labelCount} labels, ${folderCount} folders, ${conversationCount} conversations, ${messageCount} messages`,
  );
  console.log(`  #general:      ${channelMessageCount} messages`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
