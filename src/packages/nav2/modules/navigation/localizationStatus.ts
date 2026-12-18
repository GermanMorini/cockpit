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

export const startBlockedEvent = "nav2.mission.startBlocked";
export type StartBlocked = { kind: "route" | "patrol"; reason: "waiting" | "paused" };

export function localizationRejection(reason: unknown): StartBlocked["reason"] | undefined {
  const text = reason instanceof Error ? reason.message : String(reason ?? "");
  if (/\b(localization pause is active|route_localization_paused|localization_paused)\b/i.test(text)) return "paused";
  if (/\blocalization_not_ready\b/i.test(text)) return "waiting";
}

export function localizationSummary(status?: LocalizationStatus): string {
  if (status?.reversing) return "Esperá a que el robot termine de retroceder y se detenga.";
  switch (status?.state) {
    case "WAIT_POSITION": return "El robot todavía no sabe dónde está. Esperá a que reciba señal del GPS.";
    case "WAIT_HEADING": return "El robot todavía no sabe hacia dónde apunta. Pedile al operador que lo haga avanzar en línea recta, en modo manual y en una zona despejada.";
    case "ALIGNING": return "El robot está comprobando dónde está y hacia dónde apunta. Esperá unos segundos.";
    case "RECOVERING": return "El robot está comprobando su posición. Esperá unos segundos.";
    case "DEGRADED": return "El robot perdió precisión. Esperá a que se recupere la señal del GPS.";
    default: return "El robot todavía no pudo confirmar dónde está o hacia dónde apunta. Si el aviso se repite, pedí asistencia.";
  }
}
