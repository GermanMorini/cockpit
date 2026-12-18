import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { bootstrapApp } from "../core/bootstrap/bootstrapApp";
import type { RobotDispatcher } from "../packages/nav2/modules/navigation/dispatcher/impl/RobotDispatcher";
import type { NavigationService } from "../packages/nav2/modules/navigation/service/impl/NavigationService";
import { OperatorAlerts } from "../packages/nav2/modules/navigation/frontend/OperatorAlerts";
import { localizationSummary, parseLocalization } from "../packages/nav2/modules/navigation/localizationStatus";

const guard = (state: string) => ({
  state, route_ready: state === "TRACKING", pause_latched: state === "FAULT", reverse_pending: false
});

async function setup() {
  const runtime = await bootstrapApp();
  const sidebar = runtime.contributions.get("nav2.sidebar.navigation");
  if (sidebar?.slot !== "sidebar") throw new Error("Missing navigation sidebar");
  const navigation = runtime.getService<NavigationService>("nav2.service.navigation");
  const connection = runtime.getService<{
    applyTransportStatus: (status: { connected: boolean; intentional: boolean; reason: string }) => void;
  }>("nav2.service.connection");
  const dispatcher = runtime.dispatchers.get("nav2.dispatcher.robot")!.dispatcher as RobotDispatcher;
  connection.applyTransportStatus({ connected: true, intentional: false, reason: "" });
  navigation.applyLocalControlLock(false, "SIM_BACKEND");
  navigation.queueWaypoint({ x: 10, y: 10 });
  navigation.queueWaypoint({ x: 20, y: 20 });
  const publish = (data: Record<string, unknown>) => act(() => {
    dispatcher.handleIncoming({ op: "state", ...data }, dispatcher.transportId);
  });
  return { runtime, navigation, sidebar, publish };
}

it("explains immediate and deferred rejection without restarting a route", async () => {
  const { runtime, sidebar, navigation, publish } = await setup();
  const send = vi.spyOn(navigation, "sendRouteMission")
    .mockRejectedValueOnce(new Error("localization_not_ready"))
    .mockResolvedValueOnce({ inputCount: 2, expandedCount: 2, loopRoute: false, preparationId: 9 });
  render(<>{sidebar.render()}<OperatorAlerts runtime={runtime} /></>);
  const start = () => fireEvent.click(screen.getByText("INICIAR RUTA"));
  start();
  const popup = await screen.findByRole("alert");
  expect(popup.closest(".nav-operator-notices")?.parentElement).toBe(document.body);
  expect(popup).toHaveTextContent("La ruta no pudo empezar");
  expect(popup).not.toHaveTextContent("localization_not_ready");
  expect(popup).toHaveTextContent("dónde está o hacia dónde apunta");
  publish({ op: "nav_telemetry", gnss_guard: guard("WAIT_HEADING") });
  expect(popup).toHaveTextContent("todavía no sabe hacia dónde apunta");
  publish({ gnss_guard: guard("TRACKING") });
  expect(popup).toHaveTextContent("ya sabe dónde está");
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(send).toHaveBeenCalledOnce();
  start();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  publish({ op: "nav_event", component: "route_executor", code: "ROUTE_PREPARATION_REJECTED",
    details: [{ key: "preparation_id", value: "9" }, { key: "reason", value: "localization_not_ready" }] });
  expect(await screen.findByRole("alert")).toHaveTextContent("La ruta no pudo empezar");
  publish({ op: "nav_telemetry", gnss_guard: null });
  expect(screen.getByRole("alert")).not.toHaveTextContent("ya sabe dónde está");
  navigation.stopControlHeartbeat();
});

it.each(["route dispatch failed", "route preparation rejected"])("explains a paused HOME phase after %s", async (reason) => {
  const { runtime, navigation, publish } = await setup();
  render(<OperatorAlerts runtime={runtime} />);
  const patrol_mission = { phase: "paused", error: reason + ": localization_not_ready" };
  publish({ patrol_mission });
  expect(await screen.findByRole("alert")).toHaveTextContent("La patrulla está en pausa");
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  publish({ patrol_mission });
  expect(screen.queryByRole("alert")).toBeNull();
  publish({ gnss_guard: guard("FAULT") });
  expect(await screen.findByRole("alert")).toHaveTextContent("Mantenelo detenido");
  navigation.stopControlHeartbeat();
});

it("distinguishes acquisition, alignment and degradation and rejects malformed status", () => {
  expect(parseLocalization({ ...guard("TRACKING"), route_ready: "false" })).toBeUndefined();
  expect(localizationSummary(parseLocalization(guard("WAIT_POSITION"))!)).toMatch(/dónde está/);
  expect(localizationSummary(parseLocalization(guard("ALIGNING"))!)).toMatch(/comprobando/);
  expect(localizationSummary(parseLocalization(guard("DEGRADED"))!)).toMatch(/perdió precisión/);
});

it("shows a plain Spanish popup when patrol cannot start before heading confirmation", async () => {
  const { runtime, sidebar, navigation, publish } = await setup();
  navigation.queueWaypoint({ x: 30, y: 30, role: "home" });
  navigation.useQueuedWaypointsAsPatrolLoop();
  navigation.toggleWaypointSelection(0);
  navigation.setPatrolDepartEntryFromSelected();
  const send = vi.spyOn(navigation, "sendPatrolMission")
    .mockRejectedValueOnce(new Error("localization_not_ready"))
    .mockResolvedValueOnce({ inputCount: 2, expandedCount: 2, preparationId: 17 });
  render(<>{sidebar.render()}<OperatorAlerts runtime={runtime} /></>);
  publish({ gnss_guard: guard("WAIT_HEADING") });
  const start = () => fireEvent.click(screen.getByText("INICIAR PATRULLA"));
  start();
  const popup = await screen.findByRole("alert");
  expect(popup.closest("aside")).toHaveClass("nav-operator-notice");
  expect(popup).toHaveTextContent("La patrulla no pudo empezar");
  expect(popup).toHaveTextContent("hacia dónde apunta");
  expect(popup).toHaveTextContent("en línea recta");
  expect(popup).not.toHaveTextContent(/RTK|GNSS|WAIT_HEADING|localization_not_ready/);
  fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
  expect(send).toHaveBeenCalledOnce();
  start();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  publish({ gnss_guard: guard("WAIT_POSITION"), patrol_mission: {
    preparation_id: 17, preparation_status: "rejected", preparation_rejection: "localization_not_ready"
  } });
  expect(await screen.findByRole("alert")).toHaveTextContent("todavía no sabe dónde está");
  navigation.stopControlHeartbeat();
});
