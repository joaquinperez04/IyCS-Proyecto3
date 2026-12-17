import { Fragment, useState, type CSSProperties } from 'react';
import { getEquipmentReport } from './equipment-usage.ts';
import { HourlyChart } from './HourlyChart.tsx';
import { usePeriodReport } from './period-report.tsx';
import { formatWorkoutDate } from '../workouts/workouts.ts';

/** US-030: ranking del equipamiento por usos; al tocar uno se ven sus horarios. */
export function EquipmentPanel() {
  const { report, loading, failed, controls } = usePeriodReport('equipment', 'el uso del equipamiento', getEquipmentReport);
  const [selected, setSelected] = useState<string | null>(null);
  const max = report?.equipment[0]?.uses ?? 0;

  return <section aria-label="Equipamiento" aria-busy={loading}>
    <p className="context">Cada ejercicio realizado cuenta un uso de su equipamiento</p>
    {controls}
    {!failed && report && report.uses === 0 &&
      <div className="empty">
        <h2>Sin usos en el período</h2>
        <p>No hay ejercicios realizados entre el {formatWorkoutDate(report.period.from)} y el {formatWorkoutDate(report.period.to)}. Probá con otro período.</p>
      </div>}
    {!failed && report && report.uses > 0 && <>
      <p className="small muted">Tocá un equipo para ver en qué días y horarios se usa más.</p>
      <ul className="equipment-ranking" aria-label="Equipamiento de más a menos usado">
        {report.equipment.map(item => <Fragment key={item.equipment}>
          <li>
            <button type="button" className="equipment-row" aria-expanded={selected === item.equipment}
              onClick={() => setSelected(value => value === item.equipment ? null : item.equipment)}>
              <span className="equipment-name">{item.equipment}</span>
              <span className="equipment-count">{item.uses} {item.uses === 1 ? 'uso' : 'usos'} · {item.percent} %</span>
              <span className="equipment-bar" aria-hidden="true"><span style={{ '--bar': item.uses / max * 100 + '%' } as CSSProperties} /></span>
            </button>
          </li>
          {selected === item.equipment &&
            <li className="equipment-detail">
              <HourlyChart key={report.period.from + report.period.to + item.equipment} days={item.hourly} open={8}
                describe={value => value === 1 ? '1 uso' : value + ' usos'} />
            </li>}
        </Fragment>)}
      </ul>
      <p className="small muted footnote">
        No incluye peso corporal, con lastre ni asistido. «Máquina» agrupa todas las máquinas del catálogo. Horario del gimnasio: 8 a 22 h.
      </p>
    </>}
  </section>;
}
