import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  aggregateOverallStatus,
  computeUptimePercent,
  mapHealthToComponents,
  worstComponentStatus,
} from "./status-aggregation.js";

describe("status aggregation", () => {
  test("all operational → operational", () => {
    const components = mapHealthToComponents({
      applicationOk: true,
      dataOk: true,
      cacheOk: true,
      storageOk: true,
    });
    assert.equal(
      aggregateOverallStatus({
        components,
        hasActiveMaintenance: false,
        hasActiveIncident: false,
      }),
      "operational",
    );
  });

  test("cache-only issue → minor disruption (notifications delayed)", () => {
    const components = mapHealthToComponents({
      applicationOk: true,
      dataOk: true,
      cacheOk: false,
      storageOk: true,
    });
    const notifications = components.find((c) => c.id === "notifications");
    assert.equal(notifications?.status, "delayed");
    assert.equal(
      aggregateOverallStatus({
        components,
        hasActiveMaintenance: false,
        hasActiveIncident: false,
      }),
      "minor_disruption",
    );
  });

  test("core unavailable → major or partial outage", () => {
    const components = mapHealthToComponents({
      applicationOk: false,
      dataOk: false,
      cacheOk: false,
      storageOk: false,
    });
    const overall = aggregateOverallStatus({
      components,
      hasActiveMaintenance: false,
      hasActiveIncident: false,
    });
    assert.ok(overall === "major_outage" || overall === "partial_outage");
  });

  test("maintenance overrides", () => {
    assert.equal(
      aggregateOverallStatus({
        components: [{ id: "messaging", status: "operational" }],
        hasActiveMaintenance: true,
        hasActiveIncident: false,
      }),
      "maintenance",
    );
  });

  test("unknown components alone → unknown", () => {
    assert.equal(
      aggregateOverallStatus({
        components: [{ id: "messaging", status: "unknown" }],
        hasActiveMaintenance: false,
        hasActiveIncident: false,
      }),
      "unknown",
    );
  });

  test("uptime not fabricated without coverage", () => {
    assert.equal(
      computeUptimePercent([
        { overall: "operational", hasMonitoringCoverage: false },
        { overall: "operational", hasMonitoringCoverage: false },
      ]),
      null,
    );
    const days = Array.from({ length: 10 }, () => ({
      overall: "operational" as const,
      hasMonitoringCoverage: true,
    }));
    assert.equal(computeUptimePercent(days), 100);
  });

  test("worst component", () => {
    assert.equal(worstComponentStatus(["operational", "delayed", "unavailable"]), "unavailable");
  });
});
