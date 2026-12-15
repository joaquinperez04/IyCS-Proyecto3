import { randomUUID } from 'node:crypto';
import { DataSource, EntitySchema } from 'typeorm';
import { ExerciseRepository } from '../domain/exercise.repository.js';
import { ADMIN_EXERCISE_SOURCE, publicExercise, type Exercise, type ExerciseInput, type ExerciseSearch } from '../domain/exercise.js';

export const ExerciseSchema = new EntitySchema<Exercise>({
  name: 'Exercise', tableName: 'exercises',
  columns: {
    id: { type: 'int', unsigned: true, primary: true, generated: 'increment' },
    source: { type: 'varchar', length: 100 }, sourceId: { name: 'source_id', type: 'varchar', length: 100 },
    name: { type: 'varchar', length: 300 }, bodyPart: { name: 'body_part', type: 'varchar', length: 100 },
    equipment: { type: 'varchar', length: 100 }, target: { type: 'varchar', length: 100 }, instructions: { type: 'text' },
  }, uniques: [{ columns: ['source', 'sourceId'] }],
});

export class TypeOrmExerciseRepository extends ExerciseRepository {
  constructor(private readonly db: DataSource) { super(); }
  findById(id: number) { return this.db.getRepository(ExerciseSchema).findOneBy({ id }); }

  create(input: ExerciseInput) {
    // Un origen propio evita que una nueva importación del archivo pise los ejercicios cargados a mano.
    return this.db.getRepository(ExerciseSchema).save({ ...input, source: ADMIN_EXERCISE_SOURCE, sourceId: randomUUID() });
  }

  async update(id: number, input: ExerciseInput) {
    const repository = this.db.getRepository(ExerciseSchema);
    const result = await repository.update({ id }, input);
    return result.affected ? repository.findOneBy({ id }) : null;
  }

  async remove(id: number): Promise<'removed' | 'not-found' | 'in-use'> {
    return this.db.transaction(async manager => {
      // Bloquear el ejercicio impide que se agregue a una rutina mientras se comprueba su uso.
      const [exercise] = await manager.query('SELECT id FROM exercises WHERE id = ? FOR UPDATE', [id]);
      if (!exercise) return 'not-found';
      const [used] = await manager.query('SELECT 1 FROM routine_exercises WHERE exercise_id = ? LIMIT 1', [id]);
      if (used) return 'in-use';
      // Los entrenamientos registrados también conservan la referencia al catálogo (US-015).
      const [trained] = await manager.query('SELECT 1 FROM workout_exercises WHERE exercise_id = ? LIMIT 1', [id]);
      if (trained) return 'in-use';
      try {
        await manager.query('DELETE FROM exercises WHERE id = ?', [id]);
      } catch (error: unknown) {
        // La clave foránea de MySQL es la última garantía si otra tabla lo referencia.
        if ((error as { errno?: number }).errno === 1451) return 'in-use';
        throw error;
      }
      return 'removed';
    });
  }

  async search({ q, bodyPart, equipment, offset }: ExerciseSearch) {
    const repository = this.db.getRepository(ExerciseSchema);
    const query = repository.createQueryBuilder('exercise');
    for (const [index, word] of q.trim().split(/\s+/u).filter(Boolean).entries()) {
      query.andWhere(`LOCATE(:word${index}, CONCAT_WS(' ', exercise.name, exercise.bodyPart, exercise.equipment, exercise.target)) > 0`, { ['word' + index]: word });
    }
    if (bodyPart) query.andWhere('exercise.bodyPart = :bodyPart', { bodyPart });
    if (equipment) query.andWhere('exercise.equipment = :equipment', { equipment });
    const [[items, total], parts, tools] = await Promise.all([
      query.orderBy('exercise.name', 'ASC').addOrderBy('exercise.id', 'ASC').skip(offset).take(20).getManyAndCount(),
      repository.createQueryBuilder('exercise').select('DISTINCT exercise.bodyPart', 'value').orderBy('value', 'ASC').getRawMany<{ value: string }>(),
      repository.createQueryBuilder('exercise').select('DISTINCT exercise.equipment', 'value').orderBy('value', 'ASC').getRawMany<{ value: string }>(),
    ]);
    return { items: items.map(publicExercise), total, bodyParts: parts.map(p => p.value), equipment: tools.map(t => t.value) };
  }
}
