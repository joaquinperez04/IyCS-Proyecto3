import { DataSource, EntitySchema, type EntityManager } from 'typeorm';
import type { TrainingRoutine } from '../domain/training-routine.js';
import { TrainingProgramNotFoundError } from '../domain/training-routine.js';
import { TrainingRoutineRepository, type SavedTrainingRoutine } from '../domain/training-routine.repository.js';
import { TrainingProgramStateError } from '../domain/training-program.js';
import { TrainingPlanSchema } from './typeorm-training-plan.repository.js';
import { TrainingProgramSchema } from './typeorm-training-program.repository.js';

export type StoredTrainingRoutine = Omit<TrainingRoutine, 'ready'> & { readyAt?: Date | null };

export const TrainingRoutineSchema = new EntitySchema<StoredTrainingRoutine>({
  name: 'TrainingRoutine', tableName: 'training_routines',
  columns: {
    id: { type: 'int', unsigned: true, primary: true, generated: 'increment' },
    programId: { name: 'program_id', type: 'int', unsigned: true },
    name: { type: 'varchar', length: 200 },
    description: { type: 'text', nullable: true },
    position: { type: 'smallint', unsigned: true },
    readyAt: { name: 'ready_at', type: 'datetime', precision: 3, nullable: true },
  },
});

export function routine({ id, programId, name, description, position, readyAt }: StoredTrainingRoutine): SavedTrainingRoutine {
  return { id: id!, programId, name, description, position, ready: readyAt != null };
}

export class TypeOrmTrainingRoutineRepository extends TrainingRoutineRepository {
  constructor(private readonly dataSource: DataSource) { super(); }

  create(programId: number, details: Pick<TrainingRoutine, 'name' | 'description'>): Promise<SavedTrainingRoutine> {
    return this.dataSource.transaction(async (manager) => {
      // Con el programa bloqueado, el siguiente día no puede asignarse dos veces.
      await lockProgram(manager, programId);
      const [{ last }] = await manager.query('SELECT COALESCE(MAX(position), 0) AS last FROM training_routines WHERE program_id = ?', [programId]);
      return routine(await manager.getRepository(TrainingRoutineSchema).save({ programId, ...details, position: Number(last) + 1, readyAt: null }));
    });
  }

  async findByProgram(programId: number): Promise<SavedTrainingRoutine[]> {
    return (await this.dataSource.getRepository(TrainingRoutineSchema).createQueryBuilder('routine')
      .innerJoin(TrainingProgramSchema.options.name, 'program', 'program.id = routine.programId AND program.deletedAt IS NULL')
      .innerJoin(TrainingPlanSchema.options.name, 'plan', 'plan.id = program.planId AND plan.deletedAt IS NULL')
      .where('routine.programId = :programId', { programId }).orderBy('routine.position', 'ASC').getMany()).map(routine);
  }

  update(id: number, programId: number, details: Pick<TrainingRoutine, 'name' | 'description'>): Promise<SavedTrainingRoutine | null> {
    return this.dataSource.transaction(async (manager) => {
      await lockProgram(manager, programId);
      const repository = manager.getRepository(TrainingRoutineSchema);
      const result = await repository.update({ id, programId }, details);
      return result.affected ? routine(await repository.findOneByOrFail({ id })) : null;
    });
  }

  markReady(id: number, programId: number, assertExercises: (count: number) => void): Promise<SavedTrainingRoutine | null> {
    return this.dataSource.transaction(async (manager) => {
      // El mismo bloqueo que quitar ejercicios: no puede quedar lista una rutina que se está vaciando.
      await lockProgram(manager, programId);
      const repository = manager.getRepository(TrainingRoutineSchema);
      const saved = await repository.findOneBy({ id, programId });
      if (!saved) return null;
      const [{ total }] = await manager.query('SELECT COUNT(*) AS total FROM routine_exercises WHERE routine_id = ?', [id]);
      assertExercises(Number(total));
      if (saved.readyAt == null) {
        saved.readyAt = new Date();
        await repository.update({ id }, { readyAt: saved.readyAt });
      }
      return routine(saved);
    });
  }

  remove(id: number, programId: number): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      await lockProgram(manager, programId);
      const saved = await manager.getRepository(TrainingRoutineSchema).findOneBy({ id, programId });
      if (!saved) return false;
      await manager.query('DELETE FROM routine_exercises WHERE routine_id = ?', [id]);
      await manager.query('DELETE FROM training_routines WHERE id = ?', [id]);
      // En orden ascendente para respetar la unicidad del día dentro del programa.
      await manager.query('UPDATE training_routines SET position = position - 1 WHERE program_id = ? AND position > ? ORDER BY position ASC', [programId, saved.position]);
      return true;
    });
  }
}

/** Bloquea el programa disponible y rechaza escrituras si está finalizado. */
export async function lockProgram(manager: EntityManager, programId: number): Promise<void> {
  // El bloqueo coordina las escrituras con la eliminación lógica del plan que contiene al programa.
  const program = await manager.getRepository(TrainingProgramSchema).createQueryBuilder('program')
    .innerJoin(TrainingPlanSchema.options.name, 'plan', 'plan.id = program.planId AND plan.deletedAt IS NULL')
    .where('program.id = :programId AND program.deletedAt IS NULL', { programId }).setLock('pessimistic_write').getOne();
  if (!program) throw new TrainingProgramNotFoundError();
  // Bajo el mismo bloqueo que finalizar: un programa finalizado no admite cambios en sus rutinas.
  if (program.status === 'finished') throw new TrainingProgramStateError('Un programa finalizado es de solo lectura.');
}
