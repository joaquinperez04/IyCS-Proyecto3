import { useState, type CSSProperties } from 'react';
import { peakHour, WEEKDAY_NAMES } from './attendance.ts';

/**
 * Barras por hora de un día de la semana, estilo «horarios concurridos»: ocupación (US-027) o uso de un equipo (US-030).
 * \`days\`: 7 filas (lunes primero) con un valor por hora desde \`open\`. \`describe\` da el texto de un valor.
 */
export function HourlyChart({ days, open, describe }: { days: number[][]; open: number; describe: (value: number) => string }) {
  const peak = peakHour(days);
  const [weekday, setWeekday] = useState(peak?.weekday ?? 1);
  const [hover, setHover] = useState<number | null>(null);
  const day = days[weekday - 1];
  // La misma escala para todos los días, para que se puedan comparar.
  const max = peak?.value ?? 0;
  const shown = hover ?? day.indexOf(Math.max(...day));
  const value = day[shown];
  const hourLabel = (index: number) => `${open + index} a ${open + index + 1} h`;

  return <div className="occupancy-chart">
    <div className="tabs chart-metrics" role="group" aria-label="Día de la semana">
      {WEEKDAY_NAMES.map((name, index) => <button key={name} type="button" aria-label={name}
        aria-current={weekday === index + 1 ? 'true' : undefined}
        onClick={() => { setWeekday(index + 1); setHover(null); }}>{name.slice(0, 3)}</button>)}
    </div>
    <p className="occupancy-readout" aria-live="polite">
      {value > 0
        ? <><strong>{WEEKDAY_NAMES[weekday - 1]} de {hourLabel(shown)}:</strong> {describe(value)}{hover === null && ' (la hora más concurrida del día)'}</>
        : <>Sin registros los {WEEKDAY_NAMES[weekday - 1].toLowerCase()} en este período.</>}
    </p>
    <div className="occupancy-plot">
      {max > 0 && <span className="occupancy-max" aria-hidden="true">{max.toLocaleString('es-AR')}</span>}
      {day.map((count, index) => <button key={index} type="button" className="occupancy-bar"
        aria-label={`${hourLabel(index)}: ${describe(count)}`}
        aria-pressed={shown === index}
        onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}
        onFocus={() => setHover(index)} onBlur={() => setHover(null)} onClick={() => setHover(index)}>
        <span style={{ '--bar': max > 0 ? count / max * 100 + '%' : '0%' } as CSSProperties} />
      </button>)}
    </div>
    <div className="occupancy-axis" aria-hidden="true">
      {day.map((_, index) => <span key={index}>{index % 2 === 0 ? open + index : ''}</span>)}
    </div>
  </div>;
}
