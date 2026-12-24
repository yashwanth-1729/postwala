"use client";

import type { Network, PostDraft, SocialOverview } from "@/lib/social/types";
import { authHeaders } from "./host";

/** What the screen needs from the server. An interface, so the screen can be tried without any real account. */
export interface SocialApi {
  load: () => Promise<SocialOverview>;
  stats: () => Promise<SocialOverview>;
  upload: (id: string, file: File, onProgress: (share: number) => void, signal: AbortSignal) => Promise<string>;
  save: (draft: PostDraft) => Promise<void>;
  unschedule: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  retry: (id: string, network: Network) => Promise<void>;
  connect: (network: Network) => Promise<void>;
  disconnect: (network: Network) => Promise<void>;
}

/** Not the owner, or not signed in: the server answers 404 and says nothing more. */
export class NotOwner extends Error {}

async function ask<T>(body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/social", {
      method: body ? "POST" : "GET",
      headers: { ...(await authHeaders()), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new Error("No internet. Try again.");
  }
  if (res.status === 404) throw new NotOwner();
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "That did not work. Try again.");
  return data;
}

/** fetch cannot report how far an upload is, so this uses the older request that can. */
function put(url: string, file: File, onProgress: (share: number) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("Content-Type", file.type);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error("The video did not upload. Try again.")));
    x.onerror = () => reject(new Error("The upload stopped. Check your internet and try again."));
    x.onabort = () => reject(new DOMException("stopped", "AbortError"));
    signal.addEventListener("abort", () => x.abort());
    x.send(file);
  });
}

export const liveApi: SocialApi = {
  load: () => ask<SocialOverview>(),
  stats: () => ask<SocialOverview>({ do: "stats" }),
  async upload(id, file, onProgress, signal) {
    const { path, url } = await ask<{ path: string; url: string }>({ do: "upload", id, bytes: file.size, type: file.type });
    await put(url, file, onProgress, signal);
    return path;
  },
  save: async (post) => void (await ask({ do: "save", post })),
  unschedule: async (id) => void (await ask({ do: "unschedule", id })),
  remove: async (id) => void (await ask({ do: "delete", id })),
  retry: async (id, network) => void (await ask({ do: "retry", id, network })),
  async connect(network) {
    const { url } = await ask<{ url: string }>({ do: "connect", network });
    window.location.assign(url);
  },
  disconnect: async (network) => void (await ask({ do: "disconnect", network })),
};
