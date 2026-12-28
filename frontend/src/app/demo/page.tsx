import type { Metadata } from "next";
import { Demo } from "./Demo";

const commit = process.env.MNEMO_DEMO_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
export const metadata: Metadata = {
  other: { "mnemo-demo-commit": commit && /^[a-f0-9]{40}$/i.test(commit) ? commit : "local" },
  title: "Demo interactiva de QA",
  description: "Explora casos de comercio, banca y seguros sin registro. Decide qué publicar, compara contratos OpenAPI y practica el relevo con evidencia de pruebas.",
};

export default function DemoPage() {
  return <Demo />;
}
