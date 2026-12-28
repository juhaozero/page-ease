#!/usr/bin/env node
/* global process, console */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = resolve(root, ".output/chrome-mv3/manifest.json");

let manifest;
try {
  manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
} catch (error) {
  console.error(
    `Could not read ${manifestPath}. Run "pnpm build" first.`,
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
}

const expectedPermissions = ["activeTab", "scripting", "storage"];
const actualPermissions = Array.isArray(manifest.permissions)
  ? [...manifest.permissions].sort()
  : [];
const expectedOptionalHostPermissions = ["http://*/*", "https://*/*"];
const actualOptionalHostPermissions = Array.isArray(
  manifest.optional_host_permissions,
)
  ? [...manifest.optional_host_permissions].sort()
  : [];
const failures = [];

if (JSON.stringify(actualPermissions) !== JSON.stringify(expectedPermissions)) {
  failures.push(
    `Expected permissions ${JSON.stringify(expectedPermissions)}, found ${JSON.stringify(actualPermissions)}.`,
  );
}

if (
  JSON.stringify(actualOptionalHostPermissions) !==
  JSON.stringify(expectedOptionalHostPermissions)
) {
  failures.push(
    `Expected optional_host_permissions ${JSON.stringify(expectedOptionalHostPermissions)}, found ${JSON.stringify(actualOptionalHostPermissions)}.`,
  );
}

for (const forbidden of [
  "host_permissions",
  "optional_permissions",
  "content_scripts",
  "externally_connectable",
  "web_accessible_resources",
]) {
  if (forbidden in manifest) {
    failures.push(`Forbidden manifest key present: ${forbidden}`);
  }
}

if (manifest.manifest_version !== 3) {
  failures.push("Expected Manifest V3 output.");
}

if (!manifest.background?.service_worker) {
  failures.push("Expected a background service worker entry.");
}

if (manifest.action?.default_popup !== "popup.html") {
  failures.push("Expected popup.html as the action popup.");
}

if (manifest.options_ui?.page !== "options.html") {
  failures.push("Expected options.html as the options page.");
}

if (failures.length > 0) {
  console.error("Manifest check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(
  "Manifest check passed: minimal required permissions and http(s) optional host permissions only for auto mode.",
);
