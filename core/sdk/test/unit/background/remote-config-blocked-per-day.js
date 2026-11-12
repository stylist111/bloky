/*
 * This file is part of eyeo's Web Extension Ad Blocking Toolkit (EWE),
 * Copyright (C) 2006-present eyeo GmbH
 *
 * EWE is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * EWE is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with EWE.  If not, see <http://www.gnu.org/licenses/>.
 */

import expect from "expect";
import sinon from "sinon/pkg/sinon.js";
import {getBlockedPerDay, reduceBlockedPerDayPrecision}
  from "../../../src/background/remote-config/blocked-per-day.js";

describe("getBlockedPerDay", function() {
  let clock;

  beforeEach(function() {
    clock = sinon.useFakeTimers({now: Date.UTC(2026, 10, 5, 1)});
  });

  afterEach(function() {
    clock.restore();
  });

  it("returns the blocked count on the install day", function() {
    expect(getBlockedPerDay(42, Date.UTC(2026, 10, 5, 0, 30))).toBe(42);
  });

  it("divides by the UTC days since install, counting the install day", function() {
    // 26 hours after install, but on the third UTC day
    expect(getBlockedPerDay(90, Date.UTC(2026, 10, 3, 23))).toBe(30);
  });

  it("rounds down", function() {
    expect(getBlockedPerDay(9, Date.UTC(2026, 10, 4, 12))).toBe(4);
  });

  it("counts an install date in the future as the install day", function() {
    expect(getBlockedPerDay(42, Date.UTC(2026, 10, 7))).toBe(42);
  });

  it("returns undefined when the install date is unknown", function() {
    expect(getBlockedPerDay(42, 0)).toBeUndefined();
    expect(getBlockedPerDay(42, void 0)).toBeUndefined();
  });

  it("returns undefined when the blocked count is unknown", function() {
    expect(getBlockedPerDay(void 0, Date.UTC(2026, 10, 5))).toBeUndefined();
  });
});

describe("reduceBlockedPerDayPrecision", function() {
  it("rounds down to one significant digit", function() {
    const cases = [
      [0, 0], [7, 7], [10, 10], [49, 40], [55, 50], [199, 100], [437, 400],
      [999, 900], [1000, 1000], [1873, 1000]
    ];
    for (const [value, expected] of cases) {
      expect(reduceBlockedPerDayPrecision(value)).toBe(expected);
    }
  });

  it("keeps values in the same block count cohort band", function() {
    const bandEdges = [1, 10, 50, 200, 1000];
    const band = value => bandEdges.filter(edge => value >= edge).length;

    for (let value = 0; value <= 5000; value++) {
      expect(band(reduceBlockedPerDayPrecision(value))).toBe(band(value));
    }
  });
});
