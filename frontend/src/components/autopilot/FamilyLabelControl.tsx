"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { useAuth } from "@/components/providers/auth-provider";
import { setFamilyLabel } from "@/lib/api/endpoints";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Valores de la API (no cambian) → etiqueta visible en español
const LABELS: Array<[string, string]> = [
  ["unknown", "Sin etiquetar"],
  ["flaky", "Inestable"],
  ["real", "Fallo real"],
  ["maintenance", "Mantenimiento"],
  ["infra", "Infraestructura"],
];

export function FamilyLabelControl({ familyId, currentLabel, currentReason }: { familyId: string; currentLabel?: string | null; currentReason?: string | null }) {
  const { accessToken } = useAuth();
  const qc = useQueryClient();
  const [label, setLabel] = useState(currentLabel || "unknown");
  const [reason, setReason] = useState(currentReason ?? "");

  const mut = useMutation({
    mutationFn: () => setFamilyLabel(accessToken!, familyId, label, reason),
    onSuccess: () => {
      toast.success("Familia etiquetada.");
      for (const queryKey of [
        ["lineage", familyId], ["family-memory-full", familyId], ["defects"],
        ["calibration"], ["continuity"], ["brain"],
      ]) void qc.invalidateQueries({ queryKey });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mt-3 space-y-2 border-t border-zinc-100 pt-3">
      <p className="text-base font-semibold">Corregir el triaje</p>
      <div className="space-y-1">
        <Label htmlFor="cat">Categoría</Label>
        <Select value={label} onValueChange={setLabel}>
          <SelectTrigger id="cat" aria-label="Categoría">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {LABELS.map(([value, text]) => (
              <SelectItem key={value} value={value}>{text}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-zinc-500">
          Real = bug del producto · Inestable = el test falla y pasa sin cambios · Mantenimiento = test desactualizado · Infra = fallo de entorno/CI.
        </p>
      </div>
      <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="¿Qué explica esta clasificación? (opcional)" aria-label="Motivo" />
      <Button className="text-xs" disabled={mut.isPending} onClick={() => mut.mutate()}>
        {mut.isPending ? "Guardando…" : "Etiquetar familia"}
      </Button>
    </div>
  );
}
