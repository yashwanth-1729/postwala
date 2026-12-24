"use client";

// What the posting screen needs from the app around it. See src/lib/social/host.ts.

/** Sent with every request. This app logs in with a cookie, which the browser adds by itself. */
export const authHeaders = async (): Promise<Record<string, string>> => ({});

/** A link back to somewhere else in your app. This one is the whole app, so there is none. */
export const BACK: { href: string; label: string } | null = null;

/** Whether a new post starts with the AI label on. */
export const MADE_WITH_AI = false;
