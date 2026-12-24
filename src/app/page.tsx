import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Setup } from "@/components/setup";
import { Home } from "@/components/home";
import { SESSION_COOKIE, sessionIsValid } from "@/lib/session";
import { missingSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export default async function Page() {
  // A public copy that only shows the demo, such as the one linked in the README.
  if (process.env.DEMO_ONLY === "1") redirect("/demo");
  const missing = missingSettings();
  if (missing.length) return <Setup missing={missing} />;
  if (!sessionIsValid((await cookies()).get(SESSION_COOKIE)?.value)) redirect("/login");
  return <Home />;
}
