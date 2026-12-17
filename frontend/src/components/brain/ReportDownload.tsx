import { useState } from "react";
import { Download } from "lucide-react";
import { brainApi } from "@/lib/api/brain";
import { reportHtml } from "./report";
import type { Scope } from "./Task";
import s from "./brain.module.css";

export function ReportDownload({ scope }: { scope: Scope }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setPending(true);
    setError("");
    try {
      const report = await brainApi(scope.token, scope.orgId, scope.data.project).report();
      if (report.project !== scope.data.project) throw new Error("Proyecto incorrecto");
      const html = reportHtml(report, window.location.origin);
      const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `mnemo-relevo-${report.generated_at.slice(0, 10)}.html`;
        link.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      setError("No se pudo generar el informe. Actualiza el panel y comprueba tus permisos.");
    } finally {
      setPending(false);
    }
  }
  return <div>
    <button className={s.secondary} type="button" disabled={scope.busy || pending} onClick={download}>
      <Download size={16} aria-hidden />{pending ? "Preparando informe…" : "Descargar informe HTML"}
    </button>
    {error && <p className={s.notice} role="alert">{error}</p>}
  </div>;
}
