/**
 * Runnable contrast self-check for theme palettes.
 * Usage: npx tsx src/renderer/src/lib/themes.contrast.check.ts
 */
import { assertAllThemeContrast, THEME_DEFINITIONS } from "./themes.js";

assertAllThemeContrast();
console.log(`theme contrast ok (${THEME_DEFINITIONS.length} palettes)`);
