import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  classifyInstanceHost,
  isActivationAllowed,
  repairInstanceConnectionSettings,
} from "./instance-connection-core.js";

const PACKAGED = true;
const DEV = false;

/** The exact schema v1 file found on the affected desktop before the fix. */
const poisonedV1Profile = {
  activeInstanceId: "default",
  instances: [
    {
      id: "default",
      baseUrl: "http://localhost:4000",
      apiBaseUrl: "http://localhost:4000/api",
      instanceName: "GitGud",
      isLocal: true,
      lastConnectedAt: "2026-07-30T10:00:00.000Z",
    },
  ],
};

describe("instance host classification", () => {
  test("classifies loopback, private, public and invalid hosts", () => {
    assert.equal(classifyInstanceHost("http://localhost:4000"), "loopback");
    assert.equal(classifyInstanceHost("http://127.0.0.1:4000"), "loopback");
    assert.equal(classifyInstanceHost("http://[::1]:4000"), "loopback");
    assert.equal(classifyInstanceHost("http://192.168.1.20:4000"), "private");
    assert.equal(classifyInstanceHost("http://10.0.0.5"), "private");
    assert.equal(classifyInstanceHost("http://orrbit.local:4000"), "private");
    assert.equal(classifyInstanceHost("https://vmi3475237.contaboserver.net"), "public");
    assert.equal(classifyInstanceHost("not a url"), "invalid");
  });
});

describe("packaged production repair (0.1.4 localhost regression)", () => {
  test("demotes a legacy localhost active instance instead of probing it", () => {
    const { settings, repairs, upgraded } = repairInstanceConnectionSettings(
      poisonedV1Profile,
      PACKAGED,
    );
    assert.equal(settings.activeInstanceId, null, "localhost must not stay active");
    assert.equal(settings.instances.length, 1, "the entry is preserved, never deleted");
    assert.equal(settings.instances[0]?.origin, "legacy");
    assert.equal(upgraded, true);
    assert.deepEqual(repairs, [
      {
        reason: "loopback_demoted",
        instanceId: "default",
        hostname: "localhost",
        origin: "legacy",
      },
    ]);
  });

  test("falls back to a saved remote instance when the active one is demoted", () => {
    const { settings } = repairInstanceConnectionSettings(
      {
        activeInstanceId: "default",
        instances: [
          poisonedV1Profile.instances[0],
          {
            id: "remote",
            baseUrl: "https://vmi3475237.contaboserver.net",
            apiBaseUrl: "https://vmi3475237.contaboserver.net/api",
            instanceName: "GitGud",
            isLocal: false,
            lastConnectedAt: null,
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.activeInstanceId, "remote");
  });

  test("keeps an explicitly user-selected local instance active", () => {
    const { settings, repairs } = repairInstanceConnectionSettings(
      {
        schemaVersion: 2,
        activeInstanceId: "self-hosted",
        instances: [
          {
            id: "self-hosted",
            baseUrl: "http://localhost:4000",
            apiBaseUrl: "http://localhost:4000/api",
            instanceName: "Home",
            isLocal: true,
            origin: "user",
            lastConnectedAt: null,
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.activeInstanceId, "self-hosted");
    assert.equal(repairs.length, 0);
  });

  test("never demotes private LAN instances (raspberry / self-hosted)", () => {
    const { settings, repairs } = repairInstanceConnectionSettings(
      {
        activeInstanceId: "lan",
        instances: [
          {
            id: "lan",
            baseUrl: "http://192.168.1.20:4000",
            apiBaseUrl: "http://192.168.1.20:4000/api",
            instanceName: null,
            isLocal: true,
            lastConnectedAt: null,
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.activeInstanceId, "lan");
    assert.equal(repairs.length, 0);
  });

  test("development builds keep localhost active", () => {
    const { settings } = repairInstanceConnectionSettings(poisonedV1Profile, DEV);
    assert.equal(settings.activeInstanceId, "default");
  });

  test("a demoted localhost default cannot be silently re-promoted by activation rules", () => {
    const demoted = repairInstanceConnectionSettings(poisonedV1Profile, PACKAGED).settings;
    const instance = demoted.instances[0];
    assert.ok(instance);
    assert.equal(isActivationAllowed(instance, PACKAGED), false);
    assert.equal(isActivationAllowed(instance, DEV), true);
  });
});

describe("migration and corruption safety", () => {
  test("repair is deterministic and idempotent", () => {
    const first = repairInstanceConnectionSettings(poisonedV1Profile, PACKAGED);
    const second = repairInstanceConnectionSettings(first.settings, PACKAGED);
    assert.deepEqual(second.settings, first.settings);
    assert.equal(second.repairs.length, 0);
    assert.equal(second.upgraded, false);
  });

  test("garbage input yields safe empty settings", () => {
    for (const raw of [null, undefined, 42, "corrupt", [], { instances: "nope" }]) {
      const { settings } = repairInstanceConnectionSettings(raw, PACKAGED);
      assert.deepEqual(settings, { schemaVersion: 2, activeInstanceId: null, instances: [] });
    }
  });

  test("invalid URLs are dropped with a repair record while valid entries survive", () => {
    const { settings, repairs } = repairInstanceConnectionSettings(
      {
        activeInstanceId: "broken",
        instances: [
          { id: "broken", baseUrl: "ftp://example.com", apiBaseUrl: "ftp://example.com/api" },
          { id: "creds", baseUrl: "https://user:pass@host.example", apiBaseUrl: "x" },
          {
            id: "ok",
            baseUrl: "https://vmi3475237.contaboserver.net",
            apiBaseUrl: "https://vmi3475237.contaboserver.net/api",
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.instances.length, 1);
    assert.equal(settings.activeInstanceId, "ok");
    assert.equal(repairs.filter((repair) => repair.reason === "invalid_url").length, 2);
  });

  test("URL normalization strips trailing slashes and derives the API base", () => {
    const { settings } = repairInstanceConnectionSettings(
      {
        activeInstanceId: "slashy",
        instances: [
          {
            id: "slashy",
            baseUrl: "https://vmi3475237.contaboserver.net///",
            apiBaseUrl: "whatever",
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.instances[0]?.baseUrl, "https://vmi3475237.contaboserver.net");
    assert.equal(settings.instances[0]?.apiBaseUrl, "https://vmi3475237.contaboserver.net/api");
  });

  test("an explicitly cleared selection survives restarts", () => {
    // "Use another instance" stores null; sanitizing must not silently
    // re-activate the instance the user just walked away from.
    const { settings } = repairInstanceConnectionSettings(
      {
        schemaVersion: 2,
        activeInstanceId: null,
        instances: [
          {
            id: "remote",
            baseUrl: "https://vmi3475237.contaboserver.net",
            apiBaseUrl: "https://vmi3475237.contaboserver.net/api",
            instanceName: null,
            isLocal: false,
            origin: "user",
            lastConnectedAt: null,
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.activeInstanceId, null);
  });

  test("a dangling active id falls back to the first allowed instance", () => {
    const { settings } = repairInstanceConnectionSettings(
      {
        activeInstanceId: "gone",
        instances: [
          {
            id: "remote",
            baseUrl: "https://vmi3475237.contaboserver.net",
            apiBaseUrl: "https://vmi3475237.contaboserver.net/api",
          },
        ],
      },
      PACKAGED,
    );
    assert.equal(settings.activeInstanceId, "remote");
  });

  test("repair records never contain paths, tokens or full URLs", () => {
    const { repairs } = repairInstanceConnectionSettings(poisonedV1Profile, PACKAGED);
    for (const repair of repairs) {
      const serialized = JSON.stringify(repair);
      assert.doesNotMatch(serialized, /:4000|\/api|token|secret/i);
    }
  });
});
