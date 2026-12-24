"use client";

import { liveApi } from "@/components/social/api";
import { SocialScreen } from "@/components/social/social-screen";
import { Button } from "@/components/ui";
import { useRouter } from "next/navigation";

export function Home() {
  const router = useRouter();
  const logOut = async () => {
    await fetch("/api/session", { method: "DELETE" });
    router.replace("/login");
    router.refresh();
  };
  return (
    <>
      <SocialScreen api={liveApi} />
      <footer className="mx-auto max-w-4xl px-4 pb-10 sm:px-6">
        <Button variant="ghost" size="sm" className="-ml-4" onClick={() => void logOut()}>Log out</Button>
      </footer>
    </>
  );
}
