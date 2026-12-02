import { describe, expect, it } from "vitest";
import {
  addMinutesToIso,
  formatTtzDateTime,
  formatTtzDateTimeInput,
  isoToTtzDateTimeInput,
  shiftTtzDateTimeInput,
  ttzDateTimeInputToIso,
} from "./index";

describe("TTZ time zone utilities", () => {
  it("interprets datetime-local inputs as Asia/Shanghai, not the host time zone", () => {
    expect(ttzDateTimeInputToIso("2026-12-02T21:00")).toBe("2026-12-02T13:00:00.000Z");
  });

  it("formats ISO instants as UTC+8 wall time", () => {
    expect(formatTtzDateTime("2026-12-02T13:00:00.000Z")).toBe("2026-12-02 21:00:00");
    expect(isoToTtzDateTimeInput("2026-12-02T13:00:00.000Z")).toBe("2026-12-02T21:00");
  });

  it("adds a duration to an instant and produces the expected local end time", () => {
    expect(addMinutesToIso("2026-12-02T13:00:00.000Z", 120)).toBe("2026-12-02T15:00:00.000Z");
    expect(formatTtzDateTime(addMinutesToIso("2026-12-02T13:00:00.000Z", 120))).toBe("2026-12-02 23:00:00");
  });

  it("shifts local schedule fields without depending on the operating-system time zone", () => {
    expect(shiftTtzDateTimeInput("2026-12-02T21:00", 120)).toBe("2026-12-02T23:00");
    expect(formatTtzDateTimeInput("2026-12-02T21:00")).toBe("2026年12月2日 星期三 21:00");
  });
});
