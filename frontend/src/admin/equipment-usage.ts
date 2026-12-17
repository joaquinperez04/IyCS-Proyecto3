import { isRecordWithKeys } from '../validation.ts';
import { getPeriodReport, type AttendancePeriod } from './attendance.ts';

/** US-030: uso del equipamiento en el período. Un uso = un ejercicio realizado con ese equipo. */
export interface EquipmentUsage {
  equipment: string;
  uses: number;
  percent: number;
  /** 7 días (lunes primero) × 14 horas desde la apertura. */
  hourly: number[][];
}

export interface EquipmentReport {
  period: AttendancePeriod;
  uses: number;
  equipment: EquipmentUsage[];
}

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function isUsage(value: unknown): value is EquipmentUsage {
  return isRecordWithKeys(value, ['equipment', 'uses', 'percent', 'hourly']) && typeof value.equipment === 'string' &&
    value.equipment.trim().length > 0 && isCount(value.uses) && value.uses > 0 && isCount(value.percent) && value.percent <= 100 &&
    Array.isArray(value.hourly) && value.hourly.length === 7 &&
    value.hourly.every(day => Array.isArray(day) && day.length === 14 && day.every(isCount)) &&
    value.hourly.flat().reduce((sum: number, count: number) => sum + count, 0) === value.uses;
}

export function isEquipmentReport(value: unknown): value is EquipmentReport {
  return isRecordWithKeys(value, ['period', 'uses', 'equipment']) && isRecordWithKeys(value.period, ['from', 'to']) &&
    isDate(value.period.from) && isDate(value.period.to) && isCount(value.uses) &&
    Array.isArray(value.equipment) && value.equipment.every(isUsage) &&
    value.equipment.reduce((sum: number, item: EquipmentUsage) => sum + item.uses, 0) === value.uses;
}

export function getEquipmentReport(period: AttendancePeriod | null, signal: AbortSignal): Promise<EquipmentReport> {
  return getPeriodReport('/equipment', isEquipmentReport, 'el uso del equipamiento', period, signal);
}
