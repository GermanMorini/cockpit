export interface LocalizationStatus {
  state: string;
  ready: boolean;
  paused: boolean;
  reversing: boolean;
}

export function parseLocalization(value: unknown): LocalizationStatus | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Record<string, unknown>;
  if (typeof data.state !== "string" || typeof data.route_ready !== "boolean" ||
      typeof data.pause_latched !== "boolean" || typeof data.reverse_pending !== "boolean") return;
  return {
    state: data.state, ready: data.route_ready, paused: data.pause_latched, reversing: data.reverse_pending
  };
}

export function localizationSummary(status: LocalizationStatus): string {
  if (status.state === "FAULT" || status.paused) {
    return "Pausa de localización. Pedí una revisión del GPS y la orientación antes de continuar.";
  }
  if (status.reversing) return "Esperando que termine la reversa y el rover se detenga.";
  switch (status.state) {
    case "WAIT_POSITION": return "Esperando una posición GPS confiable. Revisá la señal y las correcciones RTK.";
    case "WAIT_HEADING": return "Falta confirmar la orientación. Se obtiene al avanzar en recta bajo control manual supervisado.";
    case "ALIGNING": return "Confirmando que la posición y la orientación coincidan.";
    case "RECOVERING": return "El rover está verificando una diferencia de posición. Esperá a que recupere el seguimiento.";
    case "DEGRADED": return "Localización degradada. Revisá la señal GPS y las correcciones RTK.";
    case "TRACKING": return status.ready ? "Localización lista para iniciar." : "Verificando la localización antes del inicio.";
    default: return "Estado de localización sin confirmar.";
  }
}

export function localizationRejection(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason ?? "");
  if (/\b(localization pause is active|route_localization_paused|localization_paused)\b/i.test(text)) {
    return "La navegación está pausada por localización. Pedí una revisión antes de volver a iniciar.";
  }
  if (/\blocalization_not_ready\b/i.test(text)) {
    return "El rover no confirmó la localización al iniciar. Revisá el GPS y la orientación. Cuando estén listos, volvé a iniciar la misión.";
  }
  return "";
}
