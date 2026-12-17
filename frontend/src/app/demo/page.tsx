import type { Metadata } from "next";
import { Demo } from "./Demo";

export const metadata: Metadata = { title: "Demo interactiva de QA" };

export default function DemoPage() {
  return <Demo />;
}
