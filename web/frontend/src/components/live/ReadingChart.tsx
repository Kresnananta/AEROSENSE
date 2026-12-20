import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

export default function ReadingChart({
  data,
  simple = false,
}: {
  simple?: boolean;
  data: {
    time: string;
    reading: number | null;
    raw: number | null;
    gru: number | null;
  }[];
}) {
  return (
    <div className="sensor-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="time" hide />
          <YAxis width={50} />
          <Tooltip />
          {!simple && <Legend />}
          <Line
            name="Pembacaan sensor"
            dataKey="reading"
            stroke="#0868dc"
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          {!simple && (
            <Line
              name="Input mentah"
              dataKey="raw"
              stroke="#6b8eb5"
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
          {!simple && (
            <Line
              name="Estimasi GRU (waktu pembacaan)"
              dataKey="gru"
              stroke="#0b2342"
              strokeDasharray="4 3"
              dot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
