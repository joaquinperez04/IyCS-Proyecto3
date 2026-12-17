import { openHourOf, OPEN_HOUR, CLOSE_HOUR, weekdayOf, type AttendancePeriod } from './attendance.js';

/** US-030: equipamiento que no se compra; no entra en el ranking. */
export const NON_PURCHASABLE_EQUIPMENT = ['Peso corporal', 'Con lastre', 'Asistido'];

/** Un ejercicio realizado (al menos una serie hecha) de un entrenamiento finalizado, en la hora local de su primera serie. */
export interface EquipmentUse {
  equipment: string;
  date: string;
  hour: number;
}

export interface EquipmentUsage {
  equipment: string;
  uses: number;
  /** Porcentaje entero sobre el total de usos del período. */
  percent: number;
  /** Usos por día de la semana (lunes primero) y hora desde la apertura: 7 × 14. */
  hourly: number[][];
}

export interface EquipmentReport {
  period: AttendancePeriod;
  uses: number;
  equipment: EquipmentUsage[];
}

/** US-030: ranking de equipamiento por usos, de más a menos usado, con sus horarios. */
export function buildEquipmentReport(records: EquipmentUse[], period: AttendancePeriod): EquipmentReport {
  const inPeriod = records.filter((record) => record.date >= period.from && record.date <= period.to && !NON_PURCHASABLE_EQUIPMENT.includes(record.equipment));
  const byEquipment = new Map<string, number[][]>();
  for (const record of inPeriod) {
    const hourly = byEquipment.get(record.equipment) ?? Array.from({ length: 7 }, () => Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, () => 0));
    hourly[weekdayOf(record.date) - 1][openHourOf(record.hour)] += 1;
    byEquipment.set(record.equipment, hourly);
  }
  const equipment = [...byEquipment].map(([name, hourly]) => {
    const uses = hourly.flat().reduce((sum, value) => sum + value, 0);
    return { equipment: name, uses, percent: Math.round(uses / inPeriod.length * 100), hourly };
  }).sort((a, b) => b.uses - a.uses || a.equipment.localeCompare(b.equipment));
  return { period, uses: inPeriod.length, equipment };
}
