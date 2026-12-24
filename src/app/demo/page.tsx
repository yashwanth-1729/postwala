import type { Metadata } from "next";
import { Demo } from "@/components/demo";

export const metadata: Metadata = { title: "Demo | Postwala" };

export default function DemoPage() {
  return <Demo />;
}
