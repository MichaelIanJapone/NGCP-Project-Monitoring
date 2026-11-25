import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

export default function ComponentGapChart({
  data,
}: {
  data: { name: string; months: number | null }[];
}) {
  return (
    <section className="details-chart" aria-label="Schedule gap by component">
      <h3>Schedule gap in months</h3>
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={data}>
          <XAxis dataKey="name" hide />
          <YAxis allowDecimals={false} />
          <Tooltip />
          <Bar dataKey="months" fill="#2a79d8" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </section>
  );
}
