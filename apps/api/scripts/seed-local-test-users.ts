import { PrismaClient } from "@ttz/database";
import { LOCAL_DEV_OPENID_PREFIX } from "../src/auth/local-dev-auth.constants";

const databaseUrl = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== "development" || process.env.ALLOW_LOCAL_DEV_LOGIN !== "true" || !databaseUrl) {
  throw new Error("Local test-user seeding requires development mode, ALLOW_LOCAL_DEV_LOGIN=true, and DATABASE_URL");
}

const database = new URL(databaseUrl);
const databaseHost = database.hostname.toLowerCase().replace(/^\[|\]$/g, "");
const isLoopback = databaseHost === "localhost" || databaseHost === "::1" || /^127(?:\.\d{1,3}){3}$/.test(databaseHost);
if (!isLoopback || !/^ttz(?:_local|_dev)?$/.test(database.pathname.replace(/^\//, ""))) {
  throw new Error("Refusing to seed test users outside a local ttz/ttz_local/ttz_dev database");
}

const prisma = new PrismaClient();
const demoMembers = Array.from({ length: 30 }, (_, index) => ({
  sequence: index + 1,
  role: roleForMember(index),
}));

void seedLocalTestUsers();

async function seedLocalTestUsers() {
  try {
    const specs = await prisma.specs.findMany({
      where: { role: { in: [1, 2, 3, 4] } },
      include: { classes: true },
      orderBy: { id: "asc" },
    });
    const roleSpecs = new Map<number, typeof specs>();
    for (const spec of specs) {
      if (!spec.role) continue;
      roleSpecs.set(spec.role, [...(roleSpecs.get(spec.role) ?? []), spec]);
    }
    for (const role of [1, 2, 3, 4]) {
      if (!roleSpecs.get(role)?.length) throw new Error(`No reference specialization found for role ${role}`);
    }

    for (const member of demoMembers) {
      const availableSpecs = roleSpecs.get(member.role);
      if (!availableSpecs?.length) throw new Error(`No specialization found for test role ${member.role}`);
      const spec = availableSpecs[(member.sequence - 1) % availableSpecs.length];
      const suffix = String(member.sequence).padStart(2, "0");
      const openid = `${LOCAL_DEV_OPENID_PREFIX}member-${suffix}`;
      const displayName = `测试成员${suffix}`;
      const characterName = `训练木桩${suffix}`;
      const user = await prisma.user.upsert({
        where: { openid },
        create: {
          openid,
          name: displayName,
          wxNickname: `TTZ Local Test ${suffix}`,
          guildNickname: displayName,
          privilege: 0,
          isApproved: 1,
          status: 1,
        },
        update: {
          name: displayName,
          wxNickname: `TTZ Local Test ${suffix}`,
          guildNickname: displayName,
          privilege: 0,
          isApproved: 1,
          status: 1,
          rejectReason: null,
        },
      });
      await prisma.character.upsert({
        where: {
          serverRegion_serverSlug_name: { serverRegion: "local", serverSlug: "ttz-test", name: characterName },
        },
        create: {
          userId: user.id,
          name: characterName,
          serverName: "本地测试服",
          serverSlug: "ttz-test",
          serverRegion: "local",
          classId: spec.class,
          activeSpecName: spec.name,
          level: 90,
          averageItemLevel: 700,
          itemLevel: 700,
          isMain: 1,
          wclId: BigInt(`9900000000${suffix}`),
          wclCanonicalId: BigInt(`9900000000${suffix}`),
        },
        update: {
          userId: user.id,
          classId: spec.class,
          activeSpecName: spec.name,
          isMain: 1,
          isRetired: 0,
        },
      });
    }

    process.stdout.write(`Local test data ready: ${demoMembers.length} approved members with characters.\n`);
  } catch (error) {
    process.exitCode = 1;
    process.stderr.write(`${error instanceof Error ? error.message : "Local test-user seeding failed"}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

function roleForMember(index: number) {
  if (index < 4) return 1;
  if (index < 11) return 2;
  return index % 2 === 0 ? 3 : 4;
}
