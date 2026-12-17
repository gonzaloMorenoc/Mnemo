import { memo, useId } from "react";

// Láminas en proyección axonométrica. La trama superior es una ilustración,
// las proporciones reales de cada dimensión se indican en la leyenda.
const plane = "M181 46 317 91 181 136 45 91Z";
const marks = [0, 1, 2, 3];
const grid = Array.from({ length: 41 }, (_, i) => i / 40);
const project = (x: number, y: number) => {
  const peak = (u: number, v: number, spread: number) =>
    Math.exp(-((x - u) ** 2 + (y - v) ** 2) * spread);
  const height = 60 * peak(.38, .29, 15) + 32 * peak(.76, .64, 28) + 17 * peak(.15, .81, 46);
  return [(181 + (x - y) * 136).toFixed(1), (46 + (x + y) * 45 - height).toFixed(1)].join(",");
};
const mesh = grid.map(i => "M" + grid.map(j => project(i, j)).join(" ") +
  "M" + grid.map(j => project(j, i)).join(" ")).join("");

export const Atlas = memo(function Atlas({ active }: { active?: number }) {
  const id = useId();
  return (
    <svg viewBox="0 0 390 244" fill="none" aria-hidden="true" focusable="false" className="block h-auto w-full">
      <defs>
        <pattern id={id + "dots"} width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r=".75" fill="#8099dc" />
        </pattern>
        <pattern id={id + "hatch"} width="4" height="4" patternTransform="rotate(32)" patternUnits="userSpaceOnUse">
          <path d="M0 0V4" stroke="#264cca" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect x="2" y="12" width="387" height="220" fill={`url(#${id}dots)`} opacity=".36" />
      <path d="M181 4V238M45 30V212M317 30V212M20 82 345 190M20 190 345 82"
        stroke="#647dc3" strokeWidth=".8" strokeDasharray="3 4" />
      {[[18, 30], [372, 30], [18, 210], [372, 210]].map(([x, y]) =>
        <path key={x + "-" + y} d={`M${x - 4} ${y}h8m-4 -4v8`} stroke="#4665b9" />)}
      {marks.slice().reverse().map(i => (
        <g key={i} transform={`translate(0 ${i * 29})`} stroke="#244ac9"
          className="motion-safe:transition-opacity" opacity={active === undefined || active === i ? 1 : .25}>
          <path d={plane} fill={["#edf3ff", "#9eb8ff", "#d9e6ff", "#adc3ff"][i]} fillOpacity={i === 0 ? .8 : .94} />
          {i === 3 && <path d={plane} fill={`url(#${id}hatch)`} />}
          {i === 2 && <g strokeWidth="1.6">
            <path d="m80 94 43 14 56-19 48 16 53-18m-157 21 55 18m49-21 25 8" />
            <circle cx="123" cy="108" r="4" fill="white" />
            <circle cx="227" cy="105" r="4" fill="white" />
          </g>}
          {i === 1 && <g strokeWidth=".8">{Array.from({ length: 15 }, (_, j) =>
            <path key={j} d={`M${45 + 8.5 * (j + 1)} ${91 + 45 / 16 * (j + 1)}l136 -45`} />)}</g>}
          {i === 0 && <path d={mesh} strokeWidth=".85" strokeLinejoin="round" />}
          <path d="m45 91 136 45 136-45" strokeWidth="1.7" />
          <circle cx="317" cy="91" r="2.6" fill={active === i ? "#fe6540" : "#274ed5"} />
          <path d="M321 91h28" strokeWidth=".8" />
          <text x="355" y="95" fontSize="12" className="font-mono" stroke="none" fill="#2544a5">0{i + 1}</text>
        </g>
      ))}
      <path d="M45 91v87M181 136v87" stroke="#315cd9" strokeDasharray="2 3" />
    </svg>
  );
});
