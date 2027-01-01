import type { SignupDecisionInput, SignupIntent, SignupStatus } from "@ttz/contracts";

type SignupDecisionAction = SignupDecisionInput["action"];

/** 根据成员提交意图生成未经团长处理的有效报名状态。 */
export function initialSignupStatus(intent: SignupIntent): SignupStatus {
  if (intent === "LEAVE") return "LEAVE";
  if (intent === "SUBSTITUTE") return "BENCH";
  return "PENDING";
}

/** 判断团长动作能否应用于当前报名状态。 */
export function canApplySignupDecision(
  intent: SignupIntent,
  status: SignupStatus,
  action: SignupDecisionAction,
): boolean {
  if (intent === "LEAVE" || status === "LEAVE" || status === "CANCELLED" || status === "REJECTED") return false;
  if (action === "CONFIRM" || action === "REJECT") return status === "PENDING" || status === "BENCH";
  if (action === "SET_SUBSTITUTE") return status === "PENDING" || status === "CONFIRMED";
  return status === "CONFIRMED" || (status === "BENCH" && intent === "SIGNUP");
}

/** 返回团长动作后的状态；撤销确认恢复成员最初的报名意图。 */
export function signupStatusAfterDecision(intent: SignupIntent, action: SignupDecisionAction): SignupStatus {
  if (action === "REJECT") return "REJECTED";
  if (action === "CONFIRM") return "CONFIRMED";
  if (action === "SET_SUBSTITUTE") return "BENCH";
  return initialSignupStatus(intent);
}

export function canMemberChangeSignup(input: {
  now: Date;
  signupDeadline: Date | null;
  activityStatus: number;
  rosterLockedAt: Date | null;
  signupStatus?: SignupStatus;
}) {
  if (input.activityStatus !== 1 || !input.signupDeadline || input.now >= input.signupDeadline || input.rosterLockedAt)
    return false;
  return input.signupStatus !== "CONFIRMED";
}
