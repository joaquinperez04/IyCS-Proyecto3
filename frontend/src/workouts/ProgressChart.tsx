import { useLayoutEffect, useRef, useState } from 'react';
import { formatMetric, niceTicks, PROGRESS_RANGES, progressMetrics, progressPoints, rangeStart, type ExerciseProgress, type ProgressMetric } from './progress.ts';

const HEIGHT = 200;
const MARGIN = { top: 16, right: 16, bottom: 28, left: 52 };
const shortDate = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateLabel = (date: string) => shortDate.format(new Date(date + 'T00:00:00Z'));
// Fecha local de hoy, como las fechas de los entrenamientos.
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
// Con más puntos la línea sola se lee mejor; el punto aparece al pasar el puntero.
const MAX_DOTS = 30;

/**
 * US-017: evolución de un ejercicio en una línea, con una métrica a elegir. Al pasar el puntero (o el dedo) una guía
 * vertical marca el entrenamiento más cercano. La tabla de abajo tiene todos los valores.
 */
export function ProgressChart({ entry }: { entry: ExerciseProgress }) {
  const metrics = progressMetrics(entry);
  const [metric, setMetric] = useState<ProgressMetric>(metrics[0].metric);
  const [months, setMonths] = useState<number | null>(3);
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  const current = metrics.find(option => option.metric === metric) ?? metrics[0];
  const from = rangeStart(months, today());
  const points = progressPoints(entry, current.metric).filter(point => from === null || point.date >= from);
  const ticks = points.length ? niceTicks(Math.min(...points.map(point => point.value)), Math.max(...points.map(point => point.value))) : [];
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const times = points.map(point => Date.parse(point.date));
  const [first, last] = [Math.min(...times), Math.max(...times)];
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (index: number) => MARGIN.left + (last === first ? plotWidth / 2 : (times[index] - first) / (last - first) * plotWidth);
  const y = (value: number) => MARGIN.top + (high - value) / (high - low) * plotHeight;
  const tick = (value: number) => current.metric === 'duration' ? formatMetric('duration', value) : new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 }).format(value);
  const nearest = (clientX: number, rect: DOMRect) => {
    const pointer = clientX - rect.left;
    return points.reduce((best, _, index) => Math.abs(x(index) - pointer) < Math.abs(x(best) - pointer) ? index : best, 0);
  };
  const shown = hover === null ? null : points[hover];
  const end = points.length - 1;

  return <section className="progress-chart" aria-label={'Evolución de ' + entry.exerciseName}>
    <div className="chart-filters">
      {metrics.length > 1
        ? <div className="tabs chart-metrics" role="group" aria-label="Métrica">
          {metrics.map(option => <button key={option.metric} type="button" aria-current={option.metric === current.metric ? 'true' : undefined}
            onClick={() => { setMetric(option.metric); setHover(null); }}>{option.label}</button>)}
        </div>
        : <span className="small muted">{current.label}</span>}
      <label className="sr-only" htmlFor={'chart-range-' + entry.exerciseId}>Período</label>
      <select id={'chart-range-' + entry.exerciseId} className="field chart-range" value={months ?? 'all'}
        onChange={event => { setMonths(event.target.value === 'all' ? null : Number(event.target.value)); setHover(null); }}>
        {PROGRESS_RANGES.map(range => <option key={range.label} value={range.months ?? 'all'}>{range.label}</option>)}
      </select>
    </div>
    <div ref={box} className="chart-box">
      {points.length < 2
        ? <p className="small muted chart-empty">{progressPoints(entry, current.metric).length >= 2
          ? 'En este período hay menos de dos entrenamientos. Elegí un período más largo.'
          : 'Con dos entrenamientos o más vas a ver la evolución.'}</p>
        : width > 0 && <>
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${current.label}: de ${formatMetric(current.metric, points[0].value)} a ${formatMetric(current.metric, points[end].value)} en ${points.length} entrenamientos`}
            onPointerMove={event => setHover(nearest(event.clientX, event.currentTarget.getBoundingClientRect()))}
            onPointerDown={event => setHover(nearest(event.clientX, event.currentTarget.getBoundingClientRect()))}
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map(value => <g key={value} className="chart-grid">
              <line x1={MARGIN.left} x2={MARGIN.left + plotWidth} y1={y(value)} y2={y(value)} />
              <text x={MARGIN.left - 8} y={y(value)} dy="0.32em" textAnchor="end">{tick(value)}</text>
            </g>)}
            <text className="chart-axis" x={MARGIN.left} y={HEIGHT - 8}>{dateLabel(points[0].date)}</text>
            <text className="chart-axis" x={MARGIN.left + plotWidth} y={HEIGHT - 8} textAnchor="end">{dateLabel(points[end].date)}</text>
            {shown && <line className="chart-crosshair" x1={x(hover!)} x2={x(hover!)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} />}
            <polyline className="chart-line" points={points.map((point, index) => `${x(index)},${y(point.value)}`).join(' ')} />
            {points.map((point, index) => <circle key={point.workoutId} className="chart-dot" cx={x(index)} cy={y(point.value)} r={hover === index ? 5.5 : 4} visibility={points.length <= MAX_DOTS || hover === index ? undefined : 'hidden'} />)}
          </svg>
          {shown &&
            <div className="chart-tooltip" role="status" style={{ left: Math.min(Math.max(x(hover!), 70), width - 70), top: Math.max(y(shown.value) - 48, 0) }}>
              <span className="muted">{dateLabel(shown.date)}</span> <strong>{formatMetric(current.metric, shown.value)}</strong>
            </div>}
        </>}
    </div>
  </section>;
}
