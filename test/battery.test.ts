import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildRows, parseReading, readBattery, type Reading, type RowId } from "../src/battery.ts";

/** Values taken from a real laptop running on battery. */
const discharging: Reading = {
  remaining: 62240,
  full: 86900,
  design: 84000,
  cycles: 3,
  chargeRate: 0,
  dischargeRate: 9305,
  charging: false,
  pluggedIn: false,
  runtime: 24079,
};

/** The row with the given id, for a reading that differs from `discharging` by `changes`. */
function row(id: RowId, changes: Partial<Reading> = {}) {
  const found = buildRows({ ...discharging, ...changes }).find((candidate) => candidate.id === id);
  assert.ok(found, `no row called ${id}`);
  return found;
}

describe("buildRows", () => {
  test("shows every row for a discharging battery", () => {
    assert.deepEqual(
      buildRows(discharging).map(({ title, value }) => [title, value]),
      [
        ["Time Remaining", "6h 41m"],
        ["Charge Level", "71%"],
        ["Power Draw", "9.3 W"],
        ["Condition", "Good"],
        ["Charge", "62.2 / 86.9 Wh"],
        ["Cycle Count", "3"],
        ["Maximum Capacity", "103%"],
        ["Power Source", "Battery"],
      ],
    );
  });

  test("shows time to full and charging power while charging", () => {
    const charging = { charging: true, pluggedIn: true, chargeRate: 45000, dischargeRate: 0 };

    assert.equal(row("time", charging).title, "Time to Full");
    assert.equal(row("time", charging).value, "33m");
    assert.equal(row("power", charging).title, "Charging Power");
    assert.equal(row("power", charging).value, "45.0 W");
    assert.equal(row("source", charging).value, "AC adapter (charging)");
  });

  test("gives no time estimate when plugged in but not charging", () => {
    const idle = { pluggedIn: true, dischargeRate: 0 };

    assert.equal(row("time", idle).value, "—");
    assert.equal(row("power", idle).value, "—");
    assert.equal(row("source", idle).value, "AC adapter (not charging)");
  });

  test("ignores a missing or impossible runtime", () => {
    assert.equal(row("time", { runtime: null }).value, "Calculating…");
    assert.equal(row("time", { runtime: 4294967295 }).value, "Calculating…");
  });

  test("rates the condition by maximum capacity", () => {
    assert.equal(row("condition", { full: 67200 }).value, "Good"); // 80%
    assert.equal(row("condition", { full: 66000 }).value, "Fair"); // 78%
    assert.equal(row("condition", { full: 50000 }).value, "Poor"); // 59%
  });

  test("says Unknown without a design capacity or cycle count", () => {
    const missing = { design: null, cycles: 0 };

    assert.equal(row("health", missing).value, "Unknown");
    assert.equal(row("condition", missing).value, "Unknown");
    assert.equal(row("cycles", missing).value, "Unknown");
  });
});

describe("parseReading", () => {
  test("parses the script output", () => {
    assert.deepEqual(parseReading(JSON.stringify(discharging)), discharging);
  });

  test("rejects a computer with no battery", () => {
    assert.throws(() => parseReading(""), /No battery/);
    assert.throws(() => parseReading(JSON.stringify({ ...discharging, full: null })), /No battery/);
  });
});

// These read the real battery, so they need a Windows laptop.
describe("readBattery", { skip: process.platform !== "win32" }, () => {
  test("reads the battery", async () => {
    const reading = await readBattery();

    assert.ok(reading.full > 0, "full charge capacity");
    assert.ok(reading.remaining > 0, "remaining capacity");
    assert.ok((reading.design ?? 0) > 0, "design capacity");
    assert.equal(typeof reading.pluggedIn, "boolean");
  });

  test("reuses a known design capacity", async () => {
    // No real battery has this value, so it can only come from the argument.
    assert.equal((await readBattery(12345)).design, 12345);
  });

  // Raycast does not pass the usual Windows variables to extensions.
  test("works with no environment variables", async () => {
    const saved = { ...process.env };
    for (const name of Object.keys(process.env)) delete process.env[name];

    try {
      const reading = await readBattery();
      assert.ok((reading.design ?? 0) > 0, "design capacity");
    } finally {
      Object.assign(process.env, saved);
    }
  });
});
