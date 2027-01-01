import { activityChanged } from "../../lib/activities";
import { apiRequest } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import type { ActivityDetail, CharacterSummary, SignupDecisionInput } from "../../lib/contracts";
import { memberTap, openMember } from "../../lib/guild";
import { detailHeader, roster, sections, type Tile } from "../../lib/roster";

function option(character: CharacterSummary) {
  return {
    id: character.id,
    name: `${character.name} · ${character.className} · ${character.realm}${character.isMain ? "（主角色）" : ""}`,
    active: character.activeSpecName,
    specs: character.availableSpecs,
  };
}
const intents = ["SIGNUP", "SUBSTITUTE", "LEAVE"] as const;
type Decision = SignupDecisionInput["action"];
Page({
  entries: [] as Tile[],
  data: {
    id: "",
    loading: true,
    error: "",
    busy: false,
    actionError: "",
    info: false,
    infoHeight: 0,
    filter: "",
    header: null as ReturnType<typeof detailHeader> | null,
    groups: [] as ReturnType<typeof sections>,
    filters: [] as ReturnType<typeof roster>["filters"],
    canDecide: false,
    drawer: "",
    selected: null as Tile | null,
    decision: "" as Decision | "",
    decisionLabel: "",
    reason: "",
    intents: ["报名", "替补", "请假"],
    intent: 0,
    characters: [] as ReturnType<typeof option>[],
    hero: 0,
    spec: 0,
    note: "",
    leaveReason: "",
    loadingHeroes: false,
    heroError: "",
    myId: "",
    preferredId: 0,
  },
  onLoad(options: Record<string, string | undefined>) {
    this.setData({ id: options.id || "" });
  },
  onShow() {
    if (!this.data.drawer) void this.load();
  },
  async onPullDownRefresh() {
    try {
      if (!this.data.drawer) await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  async load() {
    this.setData({ loading: !this.data.header, error: "", drawer: "", selected: null, characters: [] });
    try {
      const user = await requireMember();
      if (!user) return;
      if (!/^\d+$/.test(this.data.id)) throw new Error("活动不存在");
      const activity = await apiRequest<ActivityDetail>(`/activities/${this.data.id}`);
      const { entries, filters, canDecide } = roster(activity, user.id);
      this.entries = entries;
      const mine = activity.mySignup?.status === "CANCELLED" ? null : activity.mySignup;
      const filter = filters.some((item) => item.key === this.data.filter && item.count) ? this.data.filter : "";
      this.setData({
        header: detailHeader(activity),
        groups: sections(entries, filter),
        filters,
        canDecide,
        filter,
        intent: mine ? intents.indexOf(mine.signupIntent) : 0,
        note: mine?.note ?? "",
        leaveReason: mine?.leaveReason ?? "",
        myId: mine?.character?.id ?? "",
        preferredId: mine?.preferredSpecId ?? 0,
      });
    } catch (error) {
      this.setData({ error: showError(error, "活动加载失败") });
    } finally {
      this.setData({ loading: false });
    }
  },
  coverError() {
    if (this.data.header) this.setData({ "header.cover": null });
  },
  toggleInfo() {
    if (this.data.info) {
      this.setData({ info: false });
      return;
    }
    this.createSelectorQuery()
      .select(".time-inside")
      .boundingClientRect((rect) => {
        if (rect) this.setData({ infoHeight: Math.ceil(rect.height), info: true });
      })
      .exec();
  },
  tactics() {
    wx.navigateTo({ url: `/pages/tactics/index?id=${this.data.id}` });
  },
  memberTap,
  filterStatus(event: WechatMiniprogram.TouchEvent) {
    const key = String(event.currentTarget.dataset.key);
    const filter = this.data.filter === key ? "" : key;
    this.setData({ filter, groups: sections(this.entries, filter) });
  },
  focus(event: WechatMiniprogram.TouchEvent) {
    const selected = this.entries.find((item) => item.userId === String(event.currentTarget.dataset.id));
    if (!selected) return;
    this.setData({ selected, drawer: "member", decision: "", reason: "", actionError: "" });
  },
  viewProfile() {
    const userId = this.data.selected?.userId;
    if (userId && !this.data.busy) {
      this.close();
      openMember(userId);
    }
  },
  chooseDecision(event: WechatMiniprogram.TouchEvent) {
    this.pickDecision(Number(event.currentTarget.dataset.index));
  },
  pickDecision(index: number) {
    const action = this.data.selected?.actions[index];
    if (action) this.setData({ decision: action.action, decisionLabel: action.label, reason: "", actionError: "" });
  },
  reasonInput(event: WechatMiniprogram.Input) {
    this.setData({ reason: event.detail.value });
  },
  async decide() {
    const { decision, reason, selected, busy, id } = this.data;
    if (!selected || !decision || busy || !selected.actions.some((item) => item.action === decision)) return;
    if (decision === "REJECT" && !reason.trim()) {
      this.setData({ actionError: "请填写拒绝原因" });
      return;
    }
    await this.change(
      `/activities/${id}/signups/${selected.signupId}/decision`,
      "POST",
      {
        action: decision,
        reason: reason.trim() || null,
        orderIndex: selected.orderIndex,
      },
      "已处理报名",
    );
  },
  close() {
    if (!this.data.busy) this.setData({ drawer: "", selected: null, actionError: "", decision: "" });
  },
  freeze() {},
  async openSignup() {
    if (!this.data.header?.editable || this.data.busy || this.data.loadingHeroes) return;
    this.setData({ drawer: "signup", loadingHeroes: true, heroError: "", actionError: "" });
    try {
      const characters = (await apiRequest<CharacterSummary[]>("/characters"))
        .filter((hero) => !hero.isRetired)
        .map(option);
      const hero = Math.max(
        0,
        characters.findIndex((character) => character.id === this.data.myId),
      );
      this.setData({ characters, hero, spec: this.defaultSpec(characters[hero]) });
    } catch (error) {
      this.setData({ heroError: showError(error, "角色加载失败") });
    } finally {
      this.setData({ loadingHeroes: false });
    }
  },
  defaultSpec(hero: ReturnType<typeof option> | undefined) {
    if (!hero) return 0;
    return Math.max(
      0,
      hero.specs.findIndex((spec) =>
        hero.id === this.data.myId && this.data.preferredId
          ? spec.id === this.data.preferredId
          : spec.name === hero.active,
      ),
    );
  },
  selectCharacter(event: WechatMiniprogram.PickerChange) {
    const hero = Number(event.detail.value);
    this.setData({ hero, spec: this.defaultSpec(this.data.characters[hero]) });
  },
  selectSpec(event: WechatMiniprogram.TouchEvent) {
    this.setData({ spec: Number(event.currentTarget.dataset.index) });
  },
  changeIntent(event: WechatMiniprogram.TouchEvent) {
    this.setData({ intent: Number(event.currentTarget.dataset.index), actionError: "" });
  },
  editNote(event: WechatMiniprogram.Input) {
    if (this.data.intent === 2) this.setData({ leaveReason: event.detail.value });
    else this.setData({ note: event.detail.value });
  },
  async signup() {
    if (!this.data.header?.editable || this.data.busy) return;
    const { characters, hero, spec, id, intent, note, leaveReason } = this.data;
    const character = characters[hero];
    const preferredSpecId = character?.specs[spec]?.id;
    if (intent === 2 && !leaveReason.trim()) {
      this.setData({ actionError: "请填写请假原因" });
      return;
    }
    if (intent !== 2 && !preferredSpecId) {
      this.setData({ actionError: "请选择出战角色和专精" });
      return;
    }
    await this.change(
      `/activities/${id}/signups`,
      "POST",
      intent === 2
        ? { intent: "LEAVE", leaveReason: leaveReason.trim() }
        : { intent: intents[intent], characterId: character.id, preferredSpecId, note: note.trim() || null },
      intent === 2 ? "已提交请假" : "已提交报名",
    );
  },
  cancelSignup() {
    if (this.data.header?.canCancel && !this.data.busy)
      void this.change(`/activities/${this.data.id}/signups/me`, "DELETE", {}, "已撤回");
  },
  async change(path: string, method: "POST" | "DELETE", data: Record<string, unknown>, message: string) {
    if (this.data.busy) return;
    this.setData({ busy: true, actionError: "" });
    try {
      await apiRequest(path, { method, data });
      activityChanged();
      wx.showToast({ title: message, icon: "success" });
      await this.load();
    } catch (error) {
      this.setData({ actionError: showError(error, "提交失败，请重试") });
    } finally {
      this.setData({ busy: false });
    }
  },
});
