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
  const { sidebar, navigation, publish } = await setup();
  const send = vi.spyOn(navigation, "sendRouteMission")
    .mockRejectedValueOnce(new Error("localization_not_ready"))
    .mockResolvedValueOnce({ inputCount: 2, expandedCount: 2, loopRoute: false, preparationId: 9 });
  render(<>{sidebar.render()}</>);
  const start = () => fireEvent.click(screen.getByRole("button", { name: /INICIAR RUTA/ }));
  start();
  expect(await screen.findByRole("alert")).toHaveTextContent("volvé a iniciar");
  expect(screen.queryByText(/Falta confirmar/)).toBeNull();
  publish({ op: "nav_telemetry", gnss_guard: guard("WAIT_HEADING") });
  expect(screen.getByText(/Falta confirmar la orientación/)).toBeVisible();
  publish({ gnss_guard: guard("TRACKING") });
  expect(screen.getByText(/Localización lista/)).toBeVisible();
  expect(send).toHaveBeenCalledOnce();
  start();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  publish({ op: "nav_event", component: "route_executor", code: "ROUTE_PREPARATION_REJECTED",
    details: [{ key: "preparation_id", value: "9" }, { key: "reason", value: "localization_not_ready" }] });
  expect(await screen.findByRole("alert")).toHaveTextContent("no confirmó la localización");
  publish({ op: "nav_telemetry", gnss_guard: null });
  expect(screen.queryByText(/Localización lista/)).toBeNull();
  navigation.stopControlHeartbeat();
});

it.each(["route dispatch failed", "route preparation rejected"])("explains a paused HOME phase after %s", async (reason) => {
  const { runtime, navigation, publish } = await setup();
  render(<OperatorAlerts runtime={runtime} />);
  const patrol_mission = { phase: "paused", error: reason + ": localization_not_ready" };
  publish({ patrol_mission });
  expect(await screen.findByRole("alert")).toHaveTextContent("no confirmó la localización");
  fireEvent.click(screen.getByRole("button", { name: "OK" }));
  publish({ patrol_mission });
  expect(screen.queryByRole("alert")).toBeNull();
  publish({ gnss_guard: guard("FAULT") });
  expect(await screen.findByRole("alert")).toHaveTextContent("Pausa de localización");
  navigation.stopControlHeartbeat();
});

it("distinguishes acquisition, alignment and degradation and rejects malformed status", () => {
  expect(parseLocalization({ ...guard("TRACKING"), route_ready: "false" })).toBeUndefined();
  expect(localizationSummary(parseLocalization(guard("WAIT_POSITION"))!)).toMatch(/posición GPS/);
  expect(localizationSummary(parseLocalization(guard("ALIGNING"))!)).toMatch(/Confirmando/);
  expect(localizationSummary(parseLocalization(guard("DEGRADED"))!)).toMatch(/degradada/);
});
