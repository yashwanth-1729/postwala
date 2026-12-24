"use client";

import { useRouter } from "next/navigation";
import { liveApi } from "@/components/social/api";
import { SocialScreen } from "@/components/social/social-screen";

export function Home() {
  const router = useRouter();
  const logOut = async () => {
    await fetch("/api/session", { method: "DELETE" });
    router.replace("/login");
    router.refresh();
  };
  return <SocialScreen api={liveApi} onLogOut={() => void logOut()} />;
}
