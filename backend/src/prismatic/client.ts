import { getAccessToken } from "./auth.js";
import { config } from "../config.js";

export interface GraphQLErrorItem {
  message: string;
}

export interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLErrorItem[];
}

const GRAPHQL_MAX_ATTEMPTS = 3;
const RETRYABLE_HTTP_STATUS = new Set([429, 502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const code =
    err.cause && typeof err.cause === "object" && "code" in err.cause
      ? String((err.cause as { code?: string }).code)
      : "";
  return (
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    err.message.includes("fetch failed")
  );
}

export async function graphql<T>(
  query: string,
  variables?: Record<string, unknown>
): Promise<T> {
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= GRAPHQL_MAX_ATTEMPTS; attempt++) {
    try {
      const token = await getAccessToken();
      const res = await fetch(`${config.prismaticUrl}/api`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Prismatic-Client": "support-dashboard",
        },
        body: JSON.stringify({ query, variables }),
      });

      if (!res.ok) {
        const text = await res.text();
        const err = new Error(`Prismatic GraphQL HTTP ${res.status}: ${text}`);
        if (RETRYABLE_HTTP_STATUS.has(res.status) && attempt < GRAPHQL_MAX_ATTEMPTS) {
          lastError = err;
          await sleep(attempt * 750);
          continue;
        }
        throw err;
      }

      const json = (await res.json()) as GraphQLResponse<T>;
      if (json.errors?.length) {
        throw new Error(
          `Prismatic GraphQL errors: ${json.errors.map((e) => e.message).join("; ")}`
        );
      }
      if (!json.data) {
        throw new Error("Prismatic GraphQL returned no data");
      }
      return json.data;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < GRAPHQL_MAX_ATTEMPTS && isRetryableNetworkError(err)) {
        await sleep(attempt * 750);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error("Prismatic GraphQL request failed");
}

export interface PageInfo {
  hasNextPage: boolean;
  endCursor: string | null;
}

export interface Connection<T> {
  nodes: T[];
  pageInfo: PageInfo;
}

/** Paginate through all nodes of a Relay connection. */
export async function paginate<T>(
  fetchPage: (after: string | null) => Promise<Connection<T>>
): Promise<T[]> {
  const all: T[] = [];
  let after: string | null = null;
  for (;;) {
    const page = await fetchPage(after);
    all.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) break;
    after = page.pageInfo.endCursor;
  }
  return all;
}
