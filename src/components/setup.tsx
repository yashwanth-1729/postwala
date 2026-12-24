import { Frame } from "@/components/social/shell";
import type { Missing } from "@/lib/settings";

const REPO = "https://github.com/yashwanth-1729/postwala";

/** Shown until everything needed is set. Names only: it never shows a value. */
export function Setup({ missing }: { missing: Missing[] }) {
  return (
    <Frame>
      <div className="mx-auto max-w-xl px-5 py-10">
      <h1 className="pw-display text-[34px]">Almost there</h1>
      <p className="mt-3 text-[17px] leading-relaxed text-ink-2">
        Postwala is running. Add {missing.length === 1 ? "this setting" : `these ${missing.length} settings`} to its environment variables, then start it again.
      </p>
      <ul className="mt-6 divide-y divide-line rounded-[10px] bg-surface px-5">
        {missing.map((m) => (
          <li key={m.name} className="py-4">
            <code className="text-[15px] font-semibold">{m.name}</code>
            <p className="mt-1 text-[15px] leading-relaxed text-ink-2">{m.why}</p>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-[15px] leading-relaxed text-ink-2">
        The <a className="font-semibold text-accent-text underline underline-offset-4" href={`${REPO}#set-it-up`}>setup guide</a> says where each one comes from. You can also look around in the{" "}
        {/* A plain link: the demo is its own page and needs none of this. */}
        <a className="font-semibold text-accent-text underline underline-offset-4" href="/demo">demo</a> first.
      </p>
      </div>
    </Frame>
  );
}
