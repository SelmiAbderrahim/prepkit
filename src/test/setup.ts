import "@testing-library/jest-dom/vitest";

import { beforeEach } from "vitest";

import { resetAuditSink } from "@/lib/audit";
import {
  InMemoryRedis,
  __resetRedisSingleton,
  __setRedisForTesting,
} from "@/lib/redis";

/** Reset shared in-memory services before every test. */
beforeEach(() => {
  __resetRedisSingleton();
  __setRedisForTesting(new InMemoryRedis());
  resetAuditSink();
});

process.env.PII_ENCRYPTION_KEY ??=
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
