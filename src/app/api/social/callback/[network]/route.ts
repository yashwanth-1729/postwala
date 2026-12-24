import { NextResponse, type NextRequest } from "next/server";
import { host, isOwnerId } from "@/lib/social/host";
import { NetworkFailure } from "@/lib/social/http";
import { connectStartedBy, finishConnect, STATE_COOKIE } from "@/lib/social/server";
import { NETWORKS, type Network } from "@/lib/social/types";

/** Where Instagram and Google send the owner back. Trusted only with the sealed cookie from the tap that started it. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ network: string }> }) {
  const { network } = await params;
  const back = (query: Record<string, string>) => {
    const res = NextResponse.redirect(`${host.siteUrl()}${host.page}?${new URLSearchParams(query)}`, 303);
    res.cookies.set(STATE_COOKIE, "", { path: "/api/social/callback", maxAge: 0 });
    res.headers.set("Referrer-Policy", "no-referrer"); // this address holds a one-time code
    return res;
  };
  const userId = connectStartedBy(req.cookies.get(STATE_COOKIE)?.value, network, req.nextUrl.searchParams.get("state"));
  if (!userId || !NETWORKS.includes(network as Network) || !(await isOwnerId(userId))) return back({ problem: "That link was too old. Tap Connect again." });
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return back({ problem: "You did not allow access, so nothing was connected." });
  try {
    await finishConnect(network as Network, code);
    return back({ connected: network });
  } catch (error) {
    return back({ problem: error instanceof NetworkFailure ? error.message : "Connecting did not work. Try again." });
  }
}
