function digits(count: number, start = 0) {
  return Array.from({ length: count }, (_, index) => String(index + start).padStart(2, "0"));
}
function dayCount(year: number, month: number) {
  return new Date(year, month, 0).getDate();
}
Component({
  properties: {
    title: { type: String, value: "请选择" },
    range: { type: Array, value: [] as (string | Record<string, string>)[] },
    rangeKey: { type: String, value: "" },
    value: { type: String, optionalTypes: [Number], value: "" },
    mode: { type: String, value: "selector" },
    disabled: { type: Boolean, value: false },
    confirmText: { type: String, value: "" },
    description: { type: String, value: "" },
  },
  data: {
    visible: false,
    labels: [] as string[],
    selected: -1,
    indices: [] as number[],
    columns: [] as string[][],
    yearStart: 0,
  },
  methods: {
    open() {
      if (this.data.disabled) return;
      const { mode, value, range, rangeKey } = this.data;
      if (mode === "selector") {
        const labels = range.map((item) => (typeof item === "string" ? item : item[rangeKey]));
        this.setData({ visible: true, labels, selected: value === "" ? -1 : Number(value) });
      } else if (mode === "date") {
        const [year, month, day] = String(value).split("-").map(Number);
        const yearStart = year - 5;
        this.setData({
          visible: true,
          yearStart,
          indices: [5, month - 1, day - 1],
          columns: [digits(16, yearStart), digits(12, 1), digits(dayCount(year, month), 1)],
        });
      } else {
        this.setData({
          visible: true,
          indices: String(value).split(":").map(Number),
          columns: [digits(24), digits(60)],
        });
      }
    },
    scroll(event: WechatMiniprogram.CustomEvent<{ value: number[] }>) {
      const indices = event.detail.value;
      if (this.data.mode === "date") {
        const max = dayCount(this.data.yearStart + indices[0], indices[1] + 1);
        indices[2] = Math.min(indices[2], max - 1);
        this.setData({ indices, "columns[2]": digits(max, 1) });
      } else this.setData({ indices });
    },
    select(event: WechatMiniprogram.TouchEvent) {
      this.commit(Number(event.currentTarget.dataset.index));
    },
    confirm() {
      const { columns, indices, mode } = this.data;
      this.commit(
        mode === "selector"
          ? 0
          : columns.map((column, index) => column[indices[index]]).join(mode === "date" ? "-" : ":"),
      );
    },
    commit(value: number | string) {
      this.close();
      this.triggerEvent("change", { value });
    },
    close() {
      this.setData({ visible: false });
    },
    freeze() {},
  },
});
