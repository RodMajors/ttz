import { describe, expect, it } from "vitest";
import {
  canApplySignupDecision,
  canMemberChangeSignup,
  initialSignupStatus,
  signupStatusAfterDecision,
} from "../service/signup-policy";

const beforeDeadline = {
  now: new Date("2026-11-12T10:00:00Z"),
  signupDeadline: new Date("2026-11-12T11:00:00Z"),
  activityStatus: 1,
  rosterLockedAt: null,
};
describe("canMemberChangeSignup", () => {
  it("allows a pending signup before the deadline", () => {
    expect(canMemberChangeSignup({ ...beforeDeadline, signupStatus: "PENDING" })).toBe(true);
  });
  it("blocks a confirmed signup even before the deadline", () => {
    expect(canMemberChangeSignup({ ...beforeDeadline, signupStatus: "CONFIRMED" })).toBe(false);
  });
  it("blocks changes at or after the deadline", () => {
    expect(
      canMemberChangeSignup({ ...beforeDeadline, now: new Date("2026-11-12T11:00:00Z"), signupStatus: "PENDING" }),
    ).toBe(false);
  });
  it("blocks changes when the roster is locked", () => {
    expect(canMemberChangeSignup({ ...beforeDeadline, rosterLockedAt: new Date(), signupStatus: "PENDING" })).toBe(
      false,
    );
  });
});

describe("signup intent and leader decision state machine", () => {
  it.each([
    ["SIGNUP", "PENDING"],
    ["SUBSTITUTE", "BENCH"],
    ["LEAVE", "LEAVE"],
  ] as const)("starts %s intent in %s", (intent, status) => {
    expect(initialSignupStatus(intent)).toBe(status);
  });

  it.each([
    ["SIGNUP", "PENDING", "REJECT", true, "REJECTED"],
    ["SUBSTITUTE", "BENCH", "REJECT", true, "REJECTED"],
    ["SIGNUP", "CONFIRMED", "REJECT", false, null],
    ["LEAVE", "LEAVE", "REJECT", false, null],
    ["SIGNUP", "PENDING", "CONFIRM", true, "CONFIRMED"],
    ["SIGNUP", "PENDING", "SET_SUBSTITUTE", true, "BENCH"],
    ["SIGNUP", "CONFIRMED", "SET_SUBSTITUTE", true, "BENCH"],
    ["SIGNUP", "CONFIRMED", "REOPEN", true, "PENDING"],
    ["SIGNUP", "BENCH", "REOPEN", true, "PENDING"],
    ["SUBSTITUTE", "BENCH", "CONFIRM", true, "CONFIRMED"],
    ["SUBSTITUTE", "CONFIRMED", "REOPEN", true, "BENCH"],
    ["SUBSTITUTE", "BENCH", "REOPEN", false, null],
    ["LEAVE", "LEAVE", "CONFIRM", false, null],
  ] as const)(
    "maps %s + %s + %s to allowed=$expectedAllowed/status=$expectedStatus",
    (intent, status, action, expectedAllowed, expectedStatus) => {
      expect(canApplySignupDecision(intent, status, action)).toBe(expectedAllowed);
      if (expectedAllowed) expect(signupStatusAfterDecision(intent, action)).toBe(expectedStatus);
    },
  );
});
