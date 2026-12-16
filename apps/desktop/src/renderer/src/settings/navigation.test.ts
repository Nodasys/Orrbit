import assert from "node:assert/strict";
import {
  assertNoDuplicateCanonicalRoutes,
  filterSettingsNav,
  resolveSettingsSectionId,
  SETTINGS_NAV,
  SETTINGS_SECTION_ALIASES,
} from "./navigation.js";
import { CANONICAL } from "./registry.js";

const errors = assertNoDuplicateCanonicalRoutes();
assert.equal(errors.length, 0, errors.join("; "));

assert.equal(resolveSettingsSectionId("application.updates"), "management.updates");
assert.equal(resolveSettingsSectionId("application.devices"), "account.security");
assert.equal(resolveSettingsSectionId("support.about"), "management.about");

assert.equal(CANONICAL.updates, "management.updates");
assert.equal(CANONICAL.diagnostics, "management.diagnostics");
assert.equal(CANONICAL.privacy, "account.privacy");

const ids = SETTINGS_NAV.map((item) => item.id);
assert.ok(ids.includes("management.about"));
assert.ok(ids.includes("legal.privacy"));
assert.ok(!ids.includes("application.updates"));
assert.ok(!ids.includes("application.devices"));

for (const legacy of Object.keys(SETTINGS_SECTION_ALIASES)) {
  assert.ok(!ids.includes(legacy), `legacy id still in nav: ${legacy}`);
}

const search = filterSettingsNav("update");
assert.ok(search.some((item) => item.id === "management.updates"));
assert.ok(!search.some((item) => item.id === "application.updates"));

const themeSearch = filterSettingsNav("theme");
assert.ok(themeSearch.some((item) => item.id === "application.appearance"));

const translated = filterSettingsNav("thème", (key) =>
  key === "settings.nav.appearance" ? "Apparence et thème" : key,
);
assert.ok(translated.some((item) => item.id === "application.appearance"));
assert.ok(filterSettingsNav("THEME").some((item) => item.id === "application.appearance"));

console.log(`settings navigation ok (${SETTINGS_NAV.length} items)`);
