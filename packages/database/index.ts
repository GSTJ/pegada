import { PrismaClient } from "@prisma/client";

import { withConnectionTimeouts } from "./connection-url";
import { env } from "./env";

// https://www.prisma.io/docs/guides/other/troubleshooting-orm/help-articles/nextjs-prisma-client-dev-practices
const globalForPrisma = global as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === "development" ? ["query"] : [],
    datasourceUrl: withConnectionTimeouts(env.DATABASE_URL),
  });

if (env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export default prisma;
