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

export class ApiSession {
  private tokens: TokenPair;
  private readonly refreshTokens: RefreshFn;
  private readonly now: () => number;

  constructor(tokens: TokenPair, refreshTokens: RefreshFn, now: () => number = Date.now) {
    this.tokens = tokens;
    this.refreshTokens = refreshTokens;
    this.now = now;
  }

  /** A valid access token, refreshed 30 seconds before it expires. */
  async accessToken(): Promise<string> {
    if (this.now() >= this.tokens.expiresAt - 30_000) {
      this.tokens = await this.refreshTokens(this.tokens.refresh);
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
    await Promise.all(
      batches.map(async (batch) => {
        const users = await fetchUsers(batch, await this.accessToken());
        fetched.push(...users);
      }),
    );

    return ids
      .map((id) => fetched.find((user) => user.id === id))
      .filter((user): user is User => user !== undefined);
  }
}