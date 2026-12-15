import type { MigrationInterface, QueryRunner } from 'typeorm';

const SOURCE = 'hasaneyldrm/exercises-dataset';

/** Traducción al castellano de los valores del dataset. También se aplicó a `data/exercises.json`. */
export const EXERCISE_DETAIL_TRANSLATIONS: Record<'body_part' | 'target' | 'equipment', Record<string, string>> = {
  body_part: {
    'waist': 'Abdomen', 'upper legs': 'Muslos', 'lower legs': 'Pantorrillas', 'back': 'Espalda', 'chest': 'Pecho',
    'upper arms': 'Brazos', 'lower arms': 'Antebrazos', 'cardio': 'Cardio', 'shoulders': 'Hombros', 'neck': 'Cuello',
  },
  target: {
    'abs': 'Abdominales', 'quads': 'Cuádriceps', 'lats': 'Dorsales', 'calves': 'Gemelos', 'pectorals': 'Pectorales',
    'glutes': 'Glúteos', 'hamstrings': 'Isquiotibiales', 'adductors': 'Aductores', 'abductors': 'Abductores', 'triceps': 'Tríceps',
    'biceps': 'Bíceps', 'delts': 'Deltoides', 'forearms': 'Antebrazos', 'traps': 'Trapecios', 'upper back': 'Espalda alta',
    'spine': 'Lumbares', 'serratus anterior': 'Serrato anterior', 'levator scapulae': 'Elevador de la escápula',
    'cardiovascular system': 'Sistema cardiovascular',
  },
  equipment: {
    'body weight': 'Peso corporal', 'dumbbell': 'Mancuerna', 'barbell': 'Barra', 'cable': 'Polea', 'leverage machine': 'Máquina',
    'band': 'Banda elástica', 'resistance band': 'Banda de resistencia', 'smith machine': 'Máquina Smith', 'kettlebell': 'Pesa rusa',
    'weighted': 'Con lastre', 'stability ball': 'Pelota de estabilidad', 'ez barbell': 'Barra Z', 'assisted': 'Asistido',
    'sled machine': 'Prensa', 'medicine ball': 'Balón medicinal', 'rope': 'Cuerda', 'roller': 'Rodillo', 'bosu ball': 'Bosu',
    'olympic barbell': 'Barra olímpica', 'wheel roller': 'Rueda abdominal', 'trap bar': 'Barra hexagonal', 'hammer': 'Martillo',
    'tire': 'Neumático', 'stationary bike': 'Bicicleta fija', 'elliptical machine': 'Elíptica', 'stepmill machine': 'Escaladora',
    'skierg machine': 'SkiErg', 'upper body ergometer': 'Ergómetro de brazos',
  },
};

/**
 * Traduce grupo muscular, músculo principal y equipamiento de los ejercicios importados. Solo cambia los valores
 * que siguen en inglés, así no pisa lo que el administrador editó y se puede volver a correr.
 */
export class TranslateExerciseDetails1792800000018 implements MigrationInterface {
  transaction = false;

  async up(runner: QueryRunner): Promise<void> {
    for (const [column, translations] of Object.entries(EXERCISE_DETAIL_TRANSLATIONS)) {
      for (const [english, spanish] of Object.entries(translations)) {
        await runner.query(`UPDATE exercises SET ${column} = ? WHERE source = ? AND ${column} = ?`, [spanish, SOURCE, english]);
      }
    }
  }

  async down(): Promise<void> {
    throw new Error('La reversión no es automática: volver a importar el catálogo original si hace falta.');
  }
}
