"use client";

import { useRef, useState } from "react";
import { FileText, UploadCloud, X } from "lucide-react";

import { exceedsUploadLimit, MAX_UPLOAD_BYTES, uploadTooLargeMessage } from "@/lib/upload-limits";

/**
 * Zona de subida con arrastrar-y-soltar. Sustituye al `<input type="file">`
 * nativo ("Seleccionar archivo Ningún archivo seleccionado"), que rompía el
 * pulido visual del resto de controles.
 */
export function FileDropzone({
  id,
  file,
  onFile,
  accept,
  hint,
  maxBytes = MAX_UPLOAD_BYTES,
}: {
  id?: string;
  file: File | null;
  onFile: (f: File | null) => void;
  accept?: string;
  hint?: string;
  /** Tamaño máximo; por defecto el límite del proxy de Vercel (ver lib/upload-limits). */
  maxBytes?: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string | null>(null);

  // El atributo `accept` solo restringe el diálogo nativo: en drag&drop hay que
  // validar a mano o cualquier tipo de archivo pasa sin aviso.
  function acceptsFile(f: File): boolean {
    if (!accept) return true;
    const ext = "." + (f.name.split(".").pop() ?? "").toLowerCase();
    return accept
      .split(",")
      .map((a) => a.trim().toLowerCase())
      .some((a) => (a.startsWith(".") ? a === ext : f.type.startsWith(a.replace("/*", "/"))));
  }

  function pick(f: File | null) {
    if (inputRef.current?.matches(":disabled")) return;
    if (inputRef.current) inputRef.current.value = "";
    const error = f && !acceptsFile(f) ? `Tipo de archivo no admitido (acepta: ${accept}).`
      : f && exceedsUploadLimit(f.size, maxBytes) ? uploadTooLargeMessage(f.size) : null;
    setRejected(error);
    // Al rechazar el reemplazo tampoco se puede enviar el archivo anterior por accidente.
    if (!error || file) onFile(error ? null : f);
  }

  return <div
    onDragOver={e => { e.preventDefault(); setDragging(true); }}
    onDragLeave={() => setDragging(false)}
    onDrop={e => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer.files?.[0];
      if (f) pick(f);
    }}
    className={`flex min-w-0 items-center rounded-xl border-2 border-dashed text-sm transition-colors ${
      dragging ? "border-primary bg-primary/5" : "border-slate-300 bg-white hover:border-primary"
    }`}>
    <input ref={inputRef} id={id} type="file" accept={accept} className="hidden"
      onChange={e => pick(e.target.files?.[0] ?? null)} />
    <button type="button" className="min-w-0 flex-1 rounded-xl px-4 py-6"
      aria-label={file ? `Archivo seleccionado: ${file.name}` : "Subir archivo"}
      onClick={() => inputRef.current?.click()}>
      {file ? <span className="flex items-center gap-2 text-slate-800">
        <FileText size={16} className="shrink-0 text-primary" />
        <span className="truncate font-medium">{file.name}</span>
        <span className="shrink-0 text-xs text-slate-600">{(file.size / 1024).toFixed(0)} KB</span>
      </span> : <span className="flex flex-col items-center gap-2 text-slate-600">
        <UploadCloud size={24} className="text-primary" />
        <span>Arrastra el archivo aquí o <span className="font-semibold text-primary">haz clic para elegirlo</span></span>
        {rejected ? <span role="alert" className="text-xs text-red-700">{rejected}</span>
          : hint && <span className="max-w-sm text-xs leading-5">{hint}</span>}
      </span>}
    </button>
    {file && <button type="button" aria-label="Quitar archivo" className="mr-2 rounded p-3 text-slate-600 hover:bg-slate-100"
      onClick={() => pick(null)}><X size={16} /></button>}
  </div>;
}
