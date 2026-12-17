import type { Metadata } from "next";
import { Demo } from "./Demo";

export const metadata: Metadata = { title: "Demo interactiva de QA", description: "Explora casos de comercio, banca y seguros sin registro. Investiga un defecto, comprueba la corrección y ensaya el relevo." };

export default function DemoPage() {
  return <Demo />;
}
