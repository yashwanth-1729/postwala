// Server-only: everything the posting tool needs from the app around it. To put the tool into an app of your own, copy
// src/lib/social, src/components/social and src/app/api/social, and rewrite only this file and src/components/social/host.ts.
import "server-only";
import { cookieOf, SESSION_COOKIE, sessionIsValid } from "@/lib/session";
import { appSecret, siteUrl, supabaseUrl } from "@/lib/settings";

const env = (name: string) => process.env[name]?.trim() ?? "";
const OWNER = "owner";

export const host = {
  name: "Postwala",
  siteUrl,
  /** The page the owner posts from. */
  page: "/",
  supabaseUrl,
  /** 32 bytes the saved logins are locked with, or null when it is not set. */
  masterKey: appSecret,
  ownerEmail: (): string | null => env("OWNER_EMAIL") || null,
  mailFrom: () => env("MAIL_FROM") || "Postwala <onboarding@resend.dev>",
};

export interface Owner {
  id: string;
  /** Adds whatever your login needs to send back, such as a refreshed cookie. */
  finish: (response: Response) => Response;
}

/** The person asking, only when they are the owner. */
export async function ownerOf(req: Request): Promise<Owner | null> {
  return sessionIsValid(cookieOf(req, SESSION_COOKIE)) ? { id: OWNER, finish: (r) => r } : null;
}

export const isOwnerId = async (id: string): Promise<boolean> => id === OWNER;
