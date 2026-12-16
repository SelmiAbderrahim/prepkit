export interface TokenPair {
  access: string;
  refresh: string;
  expiresAt: number; // epoch milliseconds
}

export interface User {
  id: string;
  name: string;
}

export type RefreshFn = (refreshToken: string) => Promise<TokenPair>;
export type FetchUsersFn = (ids: string[], accessToken: string) => Promise<User[]>;

const BATCH_SIZE = 50;
const MAX_IN_FLIGHT = 4;

export class ApiSession {
  private tokens: TokenPair;
  private readonly refreshTokens: RefreshFn;
  private readonly now: () => number;
  private refreshing: Promise<TokenPair> | null = null;

  constructor(tokens: TokenPair, refreshTokens: RefreshFn, now: () => number = Date.now) {
    this.tokens = tokens;
    this.refreshTokens = refreshTokens;
    this.now = now;
  }

  /** A valid access token, refreshed 30 seconds before it expires. */
  async accessToken(): Promise<string> {
    if (this.now() >= this.tokens.expiresAt - 30_000) {
      // Every concurrent caller shares one refresh; the refresh token is single use.
      this.refreshing ??= this.refreshTokens(this.tokens.refresh).finally(() => {
        this.refreshing = null;
      });
      this.tokens = await this.refreshing;
    }
    return this.tokens.access;
  }

  /** Load users in batches of 50, returned in the order of `ids`. */
  async loadUsers(ids: string[], fetchUsers: FetchUsersFn): Promise<User[]> {
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      batches.push(ids.slice(i, i + BATCH_SIZE));
    }

    const fetched: User[] = [];
    let next = 0;
    const worker = async () => {
      while (next < batches.length) {
        const batch = batches[next++] ?? [];
        const users = await fetchUsers(batch, await this.accessToken());
        fetched.push(...users);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(MAX_IN_FLIGHT, batches.length) }, worker),
    );

    const byId = new Map(fetched.map((user) => [user.id, user] as const));
    return ids
      .map((id) => byId.get(id))
      .filter((user): user is User => user !== undefined);
  }
}
