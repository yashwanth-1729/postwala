// Server-only: one way to call a network, so every failure ends up as one of three things the runner knows how to handle.

/** retry: may work in a few minutes. login: the owner has to connect again. fatal: trying the same thing again cannot help. */
export type FailureKind = "retry" | "login" | "fatal";

export class NetworkFailure extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    /** The HTTP status, or 0 when no answer came back. */
    readonly status = 0,
  ) {
    super(message);
  }
}

export type Fetch = typeof fetch;

/** Never put the address in an error: Meta's carries the token. */
export async function send(fetcher: Fetch, url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 25_000, ...rest } = init;
  try {
    return await fetcher(url, { ...rest, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
  } catch {
    throw new NetworkFailure("retry", "No answer. Trying again.");
  }
}

export async function jsonOf(res: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await res.json();
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Anything the network says is shown to the owner, so keep it short and free of tokens. */
export const plain = (text: unknown, fallback: string): string =>
  typeof text === "string" && text.trim() ? text.replace(/(access_token|client_secret|token|code)=[^\s&]+/gi, "$1=…").replace(/\s+/g, " ").slice(0, 240) : fallback;
