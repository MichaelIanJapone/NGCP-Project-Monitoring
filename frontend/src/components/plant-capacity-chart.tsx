import { Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { Summary } from "../lib/api";

const colors = [
  "#2769a4",
  "#168675",
  "#e0a13b",
  "#ad514e",
  "#785db1",
  "#3a8298",
  "#a66f42",
  "#52774a",
  "#c96582",
  "#76605b",
  "#7a822a",
  "#4461ad",
];
const mw = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 6 });
const percent = new Intl.NumberFormat("en-PH", { style: "percent", maximumFractionDigits: 1 });

export default function PlantCapacityChart({
  data,
}: {
  data: Summary["capacityByPlantType"];
}) {
  if (!data.length)
    return <p className="empty">No rated capacity for these plants.</p>;
  const total = data.reduce((sum, part) => sum + part.capacityMw, 0);
  const share = (capacityMw: number) => percent.format(total > 0 ? capacityMw / total : 0);
  const slices = data.map((part, index) => ({
    ...part,
    fill: colors[index % colors.length],
  }));
  return (
    <>
      <p className="capacity-chart-total">Total <strong>{mw.format(total)} MW</strong></p>
      <div className="overview-capacity-content">
      <div className="overview-capacity-plot">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="capacityMw"
              nameKey="name"
              outerRadius="100%"
              stroke="var(--surface)"
              isAnimationActive={false}
            />
            <Tooltip formatter={(value) => `${mw.format(Number(value))} MW (${share(Number(value))})`} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul
        className="overview-capacity-legend"
        aria-label="Rated capacity by plant type"
      >
        {slices.map(({ name, capacityMw, fill }) => (
          <li key={name}>
            <i aria-hidden="true" style={{ background: fill }} />
            <span>{name}</span>
            <strong>{mw.format(capacityMw)} MW <span className="capacity-share">({share(capacityMw)})</span></strong>
          </li>
        ))}
      </ul>
      </div>
    </>
  );
}
