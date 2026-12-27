// The insights of the finished demo interview, on the home page. A click opens the report.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { buildFrames, fromBase64 } from '../../../shared/replay.js';
import { Insights } from './Insights.jsx';

export default function DemoInsights({ demo }) {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  useEffect(() => {
    api('GET', `/rooms/${demo.finished.id}/report`, { key: demo.key }).then(setData, () => {});
  }, [demo]);
  const frames = useMemo(() => data && buildFrames(data.updates.map((u) => ({ ...u, data: fromBase64(u.data) }))), [data]);
  if (!data) return <div className="after__wait" />;
  const { startedAt: start, endedAt: end } = data.room;
  return <Insights frames={frames} runs={data.runs} start={start} end={end} at={end} onSeek={() => navigate(demo.finished.report)} />;
}
