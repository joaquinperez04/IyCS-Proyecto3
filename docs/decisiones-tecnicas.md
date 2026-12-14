# Decisiones técnicas

Registro de las decisiones técnicas tomadas durante la implementación. Las reglas de negocio están en las historias de usuario; acá se documenta cómo se implementan y los detalles que quedaron a criterio técnico.

## Fecha y zona horaria (etapa 1)

- El servicio `Clock` (`backend/src/shared/clock.ts`) es la única fuente de "ahora" y de "hoy". Se inyecta mediante `ClockModule`, lo que permite fijar la fecha en los tests.
- "Hoy" es la fecha calendario en `America/Argentina/Buenos_Aires`. La zona se puede cambiar con la variable `APP_TIME_ZONE`; si el valor no es válido, el servidor no arranca.
- Las fechas calendario (`finished_on` y, más adelante, `workout_date`) las calcula la aplicación, no MySQL: el contenedor de MySQL no tiene cargadas las zonas horarias con nombre.

## Ciclo de vida de programas (etapa 2)

### Base de datos (migración 011)

- Un plan admite varios programas. Se quitó la unicidad por plan y se agregaron `status` (`inactive`/`active`/`finished`), `activated_at`, `finished_at`, `finished_on` y `deleted_at`.
- MySQL garantiza un solo programa activo no eliminado por plan con la columna generada `active_plan_id`, que tiene restricción UNIQUE (el mismo patrón que la unicidad de los planes).
- Restricciones CHECK de coherencia:
  - un programa es `inactive` si y solo si no tiene `activated_at`;
  - un programa es `finished` si y solo si tiene `finished_on` y `finished_at`.
- `activated_at` distingue a los programas que llegaron a usarse. Por eso el historial incluye los eliminados después de activarse y excluye a los inactivos que nunca se usaron.
- Datos existentes:
  - los programas previos pasan a `active`, porque antes quedaban vigentes al guardarse;
  - los programas de planes ya eliminados quedan eliminados con su plan.
- Se puede retomar como la 008: cada paso comprueba antes el esquema en `information_schema`.
  - La conversión de datos solo corre si todavía no existe la restricción de activación, así que al retomar la migración no se activan programas creados después.
  - No tiene reversión automática, porque habría que decidir qué programa conservar por plan.

### Concurrencia y reglas

- Las operaciones sobre programas (crear, editar, finalizar, renovar, eliminar y la activación automática) corren en una transacción que bloquea la fila del plan con `pessimistic_write`. Así, la superposición y la unicidad del activo se evalúan sin carreras.
  - Las escrituras sobre rutinas y ejercicios bloquean la fila del programa y rechazan con 409 si está finalizado. Finalizar y renovar actualizan esa misma fila, así que no puede guardarse un cambio en un programa que se acaba de finalizar.
- No hay tareas programadas: la activación se evalúa al consultar los programas (entrenador o alumno), al crear, al finalizar y al eliminar el activo. Se activa el inactivo de inicio más temprano ya en fecha y, a igualdad, el de menor id.
- Superposición:
  - el período ocupado de un finalizado es `[inicio, mín(fin, finished_on − 1 día)]`, y si queda vacío no ocupa días;
  - el error informa el programa con el que se cruza y se devuelve como 409 con el campo `startDate`.
- La renovación ocurre en una sola transacción:
  1. finaliza el programa actual;
  2. controla la superposición del nuevo período (hoy → fin indicado);
  3. crea el nuevo programa ya activo;
  4. si se pidió, copia las rutinas en orden con sus ejercicios y recomendaciones, y devuelve los nombres de las rutinas copiadas sin ejercicios para avisarle al entrenador.
  - Si algo falla, no queda ningún cambio.
- Eliminar un programa es siempre lógico y no lo finaliza. Eliminar un plan elimina lógicamente, en la misma transacción, todos sus programas.

### API

- Programas: `PUT …/programs/:id`, `POST …/programs/:id/finish`, `POST …/programs/:id/renew` (body `{ name, endDate, copyRoutines? }`, con `copyRoutines` en `true` por defecto) y `DELETE …/programs/:id` (204).
- Historial del entrenador: `GET users/students/:studentId/program-history[/:programId]`. Exige la vinculación activa con el alumno y abarca todos sus planes, incluidos los eliminados y los de entrenadores anteriores.
- Historial del alumno: `GET users/me/planning/history[/:programId]`.
- Errores:
  - conflictos de estado → 409;
  - superposición → 409 con `fieldErrors.startDate`;
  - cambio de la fecha de inicio de un activo → 400 con `fieldErrors.startDate`;
  - programa no disponible → 404.

### Interfaz

- Las rutas del entrenador incluyen el programa: `#program/s/p`, `#program-form/s[/p]`, `#renew-program/s/p`, `#delete-program/s/p`, `#routine/s/p/r`, `#catalog/s/p/r`, `#exercise/s/p/r/…` y `#history/s[/p]`.
- En la pantalla del programa, las acciones dependen del estado:
  - un programa finalizado no muestra acciones y sus rutinas y ejercicios se ven en solo lectura;
  - en un programa activo, el formulario muestra la fecha de inicio bloqueada.
- El historial muestra la etiqueta «Eliminado» cuando corresponde, aunque el programa también haya llegado a finalizarse.

## Vista del alumno (etapa 3)

- Se reutilizan los endpoints de la etapa 2, sin agregar ninguno:
  - `GET users/me/planning`: plan, programa activo y rutinas;
  - `GET users/me/planning/routines/:id`;
  - `GET users/me/planning/history[/:programId]`.
- La identidad del alumno sale siempre de la sesión. El detalle histórico se busca solo dentro del historial del propio alumno, así que un programa ajeno, uno inactivo que nunca se usó o el activo vigente responden 404.
- La interfaz exige que el programa recibido en la planificación esté `active`: una respuesta con un programa inactivo o finalizado se rechaza como inválida.
- Si no hay programa activo, con o sin plan, se muestra «Sin programa activo».
- El historial del alumno usa la misma pantalla de solo lectura que el del entrenador (`ProgramHistoryPanel`), en las rutas `#my-history` y `#my-history/:programId`.

## Rutinas, ejercicios y tipo de medida (etapa 4)

- **Orden de las rutinas.** Cada rutina tiene `position` (único por programa, mayor que cero), que la interfaz muestra como «Día N». Una rutina nueva ocupa `MAX(position) + 1`, calculado con el programa bloqueado, así dos creaciones simultáneas no repiten el día. No hay reordenamiento manual: no fue pedido.
- **Rutina lista.** `ready_at` en NULL significa «no lista». Una rutina nueva no está lista; `POST …/routines/:id/ready` la marca solo si tiene al menos un ejercicio (si no, 409 con «Agregá al menos un ejercicio para marcar la rutina como lista.»). No hay endpoint para desmarcarla: deja de estar lista sola cuando se quita su último ejercicio, en la misma transacción, y la respuesta lo informa con «La rutina ya no está lista porque no contiene ejercicios.».
- **Eliminar una rutina** (`DELETE …/routines/:id`, 204) es físico: se borran la rutina y sus ejercicios de la planificación (el catálogo no cambia) y los días siguientes se renumeran para que sigan siendo consecutivos. La eliminación lógica se reserva para planes y programas, que tienen historial.
- **Quitar un ejercicio** de la rutina (`DELETE …/exercises/:id`, 200 con `{ noLongerReady, message }`) no toca el catálogo.
- **Tipo de medida.** Cada ejercicio de rutina se indica por repeticiones o por duración por serie (`measurement_type` + `recommended_duration_seconds`), nunca por ambas; lo garantiza también la restricción `CK_routine_exercise_measurement`. El campo es opcional en la API y por defecto son repeticiones, así los clientes y registros existentes siguen funcionando. La interfaz carga la duración en minutos:segundos, como el descanso.
- **Programas finalizados.** Marcar como lista, eliminar rutinas y quitar ejercicios responden 409, igual que el resto de las escrituras.
- **Renovación.** Las rutinas copiadas conservan su día y sus ejercicios con el tipo de medida; las que tienen ejercicios quedan listas y las vacías no (se avisa, como antes).
- **Vista del alumno e historial.** Muestran todas las rutinas del programa con «Día N» y la duración cuando corresponde; el estado «lista» solo condiciona el inicio de entrenamientos (etapa 5).
- **Migraciones 012 y 013.** Son retomables como la 008: cada paso consulta `information_schema` antes de ejecutarse. La 012 numera las rutinas existentes por id dentro de cada programa y marca como listas las que ya tienen ejercicios, mientras no exista la unicidad final. Además agrega un índice propio `IDX_training_routine_program` para la clave foránea, de modo que la unicidad `(program_id, position)` pueda quitarse y recrearse sin depender de ella.
- **Tests del backend en serie.** `npm test` usa `--test-concurrency=1`: los tests de migraciones modifican el esquema de la base compartida y, corriendo en paralelo con otros archivos, producían fallas intermitentes.

## Detalles definidos a criterio técnico (punto H)

Los marcados como pendientes se aplicarán en la etapa correspondiente.

- La duración de un entrenamiento abandonado se calcula hasta el momento del abandono. *(Etapa de entrenamientos.)*
- La clave foránea de los entrenamientos al catálogo de ejercicios es RESTRICT: US-018 impide borrar un ejercicio usado en rutinas o entrenamientos. *(Migración 014.)*
- Los ejercicios de una rutina se ordenan por id, sin columna de posición. La copia de rutinas al renovar respeta ese orden.
- Con 1 repetición, el 1RM es el mismo peso levantado. *(Progreso.)*
- Cada asistencia (alumno + día) se ubica en la franja horaria de su primer inicio. *(Reportes.)*

## Estado actual y próximos pasos

Estado al cierre de la etapa 4 (14/12/2026).

### Historias de usuario

- **Completas:** US-001 a US-007 y US-009 a US-014.
- **Parcial:** US-008. La lista de alumnos vinculados y su plan están hechos; faltan los entrenamientos realizados y el progreso del alumno, que dependen de US-015 a US-017.
- **Pendientes:** US-015 a US-023, salvo lo indicado para US-008.

Hay criterios que ya están cubiertos en el diseño, pero recién se podrán probar cuando existan los entrenamientos:

- **US-009 y US-010:** al eliminar un plan o un programa se conserva el historial de entrenamientos. La eliminación es lógica.
- **US-011:** solo se pueden iniciar rutinas listas. El estado «lista» ya existe; la restricción se aplica al iniciar un entrenamiento (etapa 5).

### Orden de trabajo que sigue

1. **Etapa 5:** US-015, registrar entrenamiento (migración 014).
2. **Etapa 6:** US-016 (historial de entrenamientos), US-017 (progreso) y lo que falta de US-008.
3. **Etapa 7:** US-021, cumplimiento de los alumnos.
4. **Etapa 8:** US-019, US-020, US-018, US-022 y US-023.

**Restricción vigente:** la asistencia de entrenadores sigue pendiente. No se implementa ni se agrega la migración 015 hasta llegar a US-022, donde las métricas de asistencia se hacen sin la parte de entrenadores.

Para la etapa 5 ya están definidos los detalles de la sección «Detalles definidos a criterio técnico (punto H)»: duración del entrenamiento abandonado, FK RESTRICT al catálogo, orden de los ejercicios, 1RM con 1 repetición y franja horaria de la asistencia.

### Puesta en marcha y pruebas

1. **Base de datos:** levantar MySQL con Docker (`compose.yaml`). En `backend`, correr `npm run db:migrate`; aplica las migraciones pendientes, incluidas la 011, la 012 y la 013. Todas se pueden volver a correr si se interrumpen.
2. **Backend:**
   - `npm test` compila y corre `test/*.test.cjs` contra la base de desarrollo, un archivo por vez (`--test-concurrency=1`); tarda unos 2 minutos.
   - Las cuentas de prueba usan el dominio `@example.test` y se borran al terminar.
   - La compilación reemplaza `dist`: si el servidor de desarrollo estaba corriendo, hay que volver a levantarlo con `npm run start:dev`.
3. **Frontend:** en `frontend`, `npx tsc --noEmit -p .` y `node --test test/*.test.mjs`. Node solo importa los archivos `.ts`, así que la lógica que se quiera probar va en `.ts` y no en componentes `.tsx`.

### Convenciones para seguir

- **Arquitectura hexagonal por módulo:** `domain`, `application`, `infrastructure` y `presentation`.
  - Los repositorios son abstractos en el dominio y se implementan con TypeORM `EntitySchema`; los providers se registran con `useFactory` en el módulo.
  - Los controladores traducen los errores: estado o conflicto → 409, dato inválido → 400, no encontrado → 404, sin acceso → 403, cualquier otro → 500 genérico.
- **Escrituras concurrentes:** se hacen dentro de transacciones, bloqueando el plan o el programa (`withPlan`, `lockProgram`).
- **Fechas:** siempre a través de `Clock`, con la zona horaria de Buenos Aires.
- **Migraciones:** van en `backend/src/infrastructure/database/migrations` con `transaction = false`, se registran en `database.module.ts` y consultan `information_schema` antes de cada paso para poder retomarse.
- **Tests por etapa:** cada etapa incluye tests de dominio, de casos de uso y HTTP con MySQL.
- **Documentación:** cada decisión técnica nueva se agrega a este documento, en la sección de su etapa.
