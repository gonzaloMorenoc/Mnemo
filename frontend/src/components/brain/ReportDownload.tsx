import { useLayoutEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { useActiveProject } from "@/components/providers/project-provider";
import { brainApi } from "@/lib/api/brain";
import { downloadReport, reportHtml } from "./report";
import type { Scope } from "./Task";
import s from "./brain.module.css";

export function ReportDownload({ scope }: { scope: Scope }) {
  const { projects, activeProject } = useActiveProject();
  const projectId = projects.find(p => p.key === activeProject)?.id;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), [scope.orgId, scope.userId, scope.data.project, projectId]);

  async function download() {
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const report = await brainApi(scope.token, scope.orgId, scope.data.project).report(controller.signal);
      if (controller.signal.aborted) return;
      if (!projectId || report.project_id !== projectId || report.project !== activeProject) {
        throw new Error("Proyecto incorrecto");
      }
      const html = reportHtml(report, window.location.origin);
      downloadReport(html, `mnemo-relevo-${report.generated_at.slice(0, 10)}.html`);
    } catch {
      if (controller.signal.aborted) return;
      setError("No se pudo generar el informe. Actualiza el panel y comprueba tus permisos.");
    } finally {
      if (request.current === controller) setPending(false);
    }
  }
  return <div>
    <button className={s.secondary} type="button" disabled={scope.busy || pending} onClick={download}>
      <Download size={16} aria-hidden />{pending ? "Preparando informe…" : "Descargar informe HTML"}
    </button>
    {error && <p className={s.notice} role="alert">{error}</p>}
  </div>;
}
