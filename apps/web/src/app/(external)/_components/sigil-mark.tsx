export const sigilContours = [
  [0, 7, 37, 7, 42, 15, 35, 15, 35, 42, 51, 54, 24, 47, 24, 15, 14, 15, 17, 25],
  [39, 2, 81, 2, 73, 15, 65, 15, 65, 58, 60, 70, 55, 58, 55, 15, 47, 15],
  [83, 7, 120, 7, 89, 40, 109, 34, 99, 46, 69, 54, 98, 15, 78, 15],
];

const mark = sigilContours.map((contour) => `M${contour.join(" ")}Z`).join("");

export function SigilMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 72" fill="currentColor" className={className}>
      <path d={mark} />
    </svg>
  );
}
