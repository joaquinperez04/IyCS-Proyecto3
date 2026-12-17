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

## Catálogo, vinculación y baja de entrenadores (US-018 a US-020)

Se adelantaron a la etapa 8 porque no dependen de los entrenamientos.

- **Catálogo (US-018).** El administrador consulta, crea, modifica y elimina ejercicios con `GET/POST/PUT/DELETE users/exercises`; la consulta también la usa el entrenador.
  - Un ejercicio tiene nombre, grupo muscular (`bodyPart`), equipamiento, músculo objetivo (`target`) e instrucciones, que cumplen el papel de descripción.
  - Los ejercicios cargados a mano usan el origen `admin`, así la importación del catálogo no los pisa.
  - No se elimina un ejercicio incluido en rutinas: el chequeo se hace en una transacción y responde 409.
- **Finalizar la vinculación (US-019).** El alumno usa `DELETE users/trainer-assignments/current` y el entrenador, `DELETE users/trainer-assignments/:studentId`. Solo se elimina el vínculo: el plan, los programas y las rutinas del alumno se conservan, y el entrenador pierde el acceso a ellos.
- **Baja de entrenadores (US-020).** El administrador los lista con `GET users/trainer-accounts` y los da de baja con `POST users/trainer-accounts/:id/disable`.
  - La baja es lógica (`users.disabled_at`, migración 014): se deshabilita la cuenta, se finalizan sus vinculaciones, se cancelan sus solicitudes pendientes y se cierran sus sesiones.
  - Una cuenta dada de baja no puede iniciar sesión (403). El aviso se da solo después de verificar la contraseña, para no revelar el estado de cuentas ajenas. Si tenía una sesión abierta, se trata como no autenticada (401).

## Registrar entrenamiento (etapa 5, US-015)

### Base de datos (migración 015)

- **`workouts`:** un entrenamiento por ejecución de una rutina. Guarda una copia de la rutina (`routine_name`, `routine_description`, `routine_position`), el programa (`program_id`), el estado (`in_progress`/`completed`; `abandoned` se quitó en la migración 017), el día del gimnasio en que se inició (`workout_date`), `started_at`, `ended_at` y un comentario general opcional.
  - `routine_id` identifica la rutina de origen **sin clave foránea**: las rutinas se eliminan físicamente y el entrenamiento debe conservarse.
  - Dos columnas generadas con UNIQUE garantizan las reglas aun con solicitudes concurrentes: `in_progress_student_id` (un solo entrenamiento en curso por alumno) y `completed_routine_id` + `workout_date` (una rutina se completa una sola vez por día).
  - CHECK: estados válidos y `ended_at` presente si y solo si el entrenamiento ya no está en curso.
- **`workout_exercises`:** copia de cada ejercicio de la rutina con toda su prescripción (`set_count`, tipo de medida, repeticiones o duración, peso, descanso y RIR), su orden (`position`, tomado del orden por id de la rutina) y el nombre del ejercicio al iniciar. La FK al catálogo es RESTRICT.
- **`workout_sets`:** una fila por serie, numerada 1..N dentro del ejercicio. Al iniciar se crean pendientes las series prescritas; una serie con `set_number > set_count` es adicional.
  - CHECK: solo una serie `done` tiene resultados, y por repeticiones o por duración, nunca ambas.
- La migración usa `CREATE TABLE IF NOT EXISTS`, que en MySQL 8 es atómico, así que se puede volver a correr.

### Reglas y concurrencia

- **Iniciar** (`POST users/me/workouts`, body `{ routineId }`): primero se activa el programa que ya llegó a su fecha, igual que al consultar la planificación. Después, en una transacción que bloquea la fila del alumno (el mismo bloqueo que usan las solicitudes y la finalización de la vinculación), se comprueba en este orden:
  1. que tenga un entrenador vinculado (`FOR SHARE`, que espera a una finalización o a una baja en curso);
  2. que no tenga otro entrenamiento en curso;
  3. que la rutina sea del programa activo de su plan vigente; si no, 404;
  4. que la rutina esté lista;
  5. que no la haya completado hoy.
- La copia de la planificación se lee con bloqueos compartidos en el orden plan → programa → rutina → ejercicios, el mismo que usa la edición del entrenador, para no copiar un estado intermedio.
- **Registrar series:** cada serie se guarda al registrarla, con su estado `done` (con resultados), `not_done` o `pending`. Los valores pueden diferir de la recomendación: solo se valida que correspondan al tipo de medida. El peso es opcional en ambos tipos.
- **Series adicionales:** se agregan ya realizadas, a continuación de las existentes, sin cambiar `set_count`. Se pueden quitar mientras el entrenamiento está en curso, y las siguientes se renumeran. Las prescritas no se quitan: se marcan como no realizadas.
- **Finalizar** (`complete`): las series pendientes pasan a `not_done` y se registra `ended_at`. La duración se calcula como `ended_at − started_at`. Exige al menos una serie realizada. Descartar borra el entrenamiento. *(Desde la migración 017.)*
- Todas las escrituras bloquean el entrenamiento filtrando por alumno y exigen que siga en curso; si no, responden 409 con `code: 'not-in-progress'`. Un entrenamiento de otro alumno responde 404, sin revelar que existe.
- La planificación puede cambiar, finalizarse o eliminarse después de iniciado el entrenamiento: el entrenamiento conserva su copia.
- US-018 también impide eliminar un ejercicio usado en entrenamientos (409). Por eso el mensaje ahora menciona «rutinas o entrenamientos registrados».

### API

Todas las rutas son del alumno, en `users/me/workouts`, y la identidad sale siempre de la sesión:

- `GET today`: `{ inProgress, completedRoutineIds }`. Devuelve el entrenamiento en curso aunque se haya iniciado otro día, para retomarlo.
- `GET :id`: un entrenamiento propio, con sus ejercicios y series.
- `POST ` (201), `PUT :id/sets/:setId`, `POST :id/exercises/:workoutExerciseId/sets` (201), `DELETE :id/sets/:setId`, `PUT :id/comment`, `POST :id/complete` (200). Todas devuelven el entrenamiento actualizado. `DELETE :id` (204) lo descarta. *(Desde la migración 017.)*
- Errores: dato inválido → 400 con `fieldErrors`; rutina, entrenamiento o serie inexistente o ajeno → 404; conflicto → 409 con un `code` (`program-ended`, `routine-not-ready`, `in-progress`, `completed-today`, `not-in-progress`, `not-extra`). El frontend muestra su propio mensaje para cada código.

### Interfaz

- En «Mi plan» aparece «Entrenamiento en curso» con el botón «Retomar», y las rutinas completadas hoy se marcan como tales.
- En la rutina se ofrece «Iniciar entrenamiento», «Retomar entrenamiento», o un aviso si está completada hoy o no está lista.
- La pantalla del entrenamiento (`#my-workout/:id`) muestra el tiempo transcurrido, el avance sobre las series prescritas y cada ejercicio con lo indicado.
  - Cada serie se registra con sus valores, que vienen precargados con lo recomendado, o se marca «No la hice». Después se puede corregir o volver a dejar pendiente.
  - También permite agregar o quitar series adicionales, escribir el comentario general, finalizar y descartar. Las dos piden confirmación; finalizar informa cuántas series pendientes quedarán como no realizadas. *(Desde la migración 017.)*
  - Un entrenamiento cerrado se ve en solo lectura.
- **Temporizador de descanso:** al registrar una serie de un ejercicio con descanso indicado, se muestra una cuenta regresiva que se puede saltar. Es solo de la interfaz y no se guarda.
- Como cada serie se guarda al registrarla, si se cierra la aplicación o se pierde la conexión, lo confirmado no se pierde y el entrenamiento se retoma desde «Mi plan» o recargando su dirección.

### Decisiones pendientes (no definidas por las historias)

Se implementó lo mínimo indicado entre paréntesis; conviene confirmarlo:

1. **Fin de la vinculación con un entrenamiento en curso:** que haya entrenador solo se exige al iniciar. Si la vinculación se finaliza (US-019) o se da de baja al entrenador (US-020) durante el entrenamiento, el alumno puede seguir registrándolo y cerrarlo. *(Sin cambios en el entrenamiento en curso.)*
2. **Programa finalizado, renovado o eliminado durante el entrenamiento:** el entrenamiento sigue y conserva su copia. *(Sin cambios en el entrenamiento en curso.)*
3. **Entrenamiento que cruza la medianoche, o que queda abierto varios días:** el día del entrenamiento es el del inicio, también para «una rutina completada por día». No hay cierre automático por tiempo. *(Queda en curso hasta que el alumno lo cierre.)*
4. **Comentarios por ejercicio:** el criterio de la US-015 menciona comentarios «sobre el entrenamiento o sobre un ejercicio», pero el pedido de implementación indica un solo comentario general. *(Resuelto: se agregó el comentario por ejercicio; ver la sección siguiente.)*
5. **RIR real:** no se registra el RIR alcanzado, solo el prescrito. *(No pedido.)*
6. **Asistencia:** la US-015 dice que al iniciar se registra la asistencia. Se toma `workouts.started_at` como registro de asistencia (alumno + día, en la franja de su primer inicio, punto H) y no se creó una tabla aparte. US-022 debe confirmar que le alcanza. *(Desde la migración 017 solo cuentan los entrenamientos finalizados.)*
7. **Límite de series adicionales:** solo el técnico de la columna (65535). *(No hay regla de negocio.)*

### Comentario por ejercicio (migración 016)

- **Base de datos:** columna `workout_exercises.comment` (`TEXT NULL`). La migración comprueba la columna en `information_schema`, así que se puede volver a correr.
- **Reglas:** las mismas que el comentario general: opcional, se recorta, hasta 2000 caracteres y vacío lo borra. Solo se escribe con el entrenamiento en curso (409 `not-in-progress` si no). Un ejercicio que no es de ese entrenamiento responde 404.
- **API:** `PUT users/me/workouts/:id/exercises/:workoutExerciseId/comment` con `{ comment }`; devuelve el entrenamiento actualizado. Cada ejercicio del entrenamiento incluye `comment`.
- **Interfaz:** cada ejercicio en curso tiene un botón de tres puntos con la opción «Agregar comentario» o «Editar comentario», para no ocupar espacio fijo. El comentario se muestra debajo de las indicaciones del ejercicio, también en el historial del alumno y en el seguimiento del entrenador. Al finalizar o abandonar se guardan los comentarios escritos y no guardados.

### Finalizar, descartar y cierre automático (migración 017)

- **Dos salidas:** finalizar o descartar. No hay pausa ni abandono.
  - **Finalizar** exige al menos una serie realizada (409 `nothing-done`); las pendientes quedan como no realizadas.
  - **Descartar** (`DELETE users/me/workouts/:id`, 204) borra el entrenamiento con sus ejercicios y series: no cuenta en el historial, el progreso, el cumplimiento ni la asistencia, y la rutina se puede volver a empezar ese día. Si el alumno intenta finalizar sin series realizadas, el diálogo ofrece descartar.
- **`workout_sets.recorded_at`:** cuándo registró el alumno cada serie (realizada o no). Vuelve a `NULL` si la serie pasa a pendiente; las que cierra la finalización no lo tienen.
- **Cierre automático:** cada 15 minutos el backend busca entrenamientos en curso sin actividad hace 3 horas (desde la última serie registrada o, si no hay, desde el inicio). Con alguna serie realizada se finalizan con `ended_at` = hora de la última serie realizada; sin ninguna se descartan. No corre al arrancar el backend, así que el cierre puede demorar hasta 15 minutos más. Cada entrenamiento se vuelve a comprobar bajo bloqueo antes de cerrarlo.
- **Datos existentes:** la migración pasó los abandonados con series realizadas a finalizados y borró el resto (y los que chocaban con otro finalizado de la misma rutina ese día). El estado `abandoned` ya no es válido en MySQL.

### Pantalla compacta del entrenamiento

- **Encabezado fijo** al bajar: rutina, menú ⋮ (comentario general y descartar), «Finalizar» y la línea con fecha, día, estado, tiempo y `registradas/prescritas series`.
- **Una fila por serie:** peso y repeticiones (o tiempo) con botones − y + (2,5 kg, 1 repetición, 5 segundos) y una casilla. Los campos se pueden escribir (peso con coma). Marcar la casilla guarda la serie como realizada; la fila queda resaltada y fija hasta desmarcarla (vuelve a pendiente con los mismos valores). Desmarcar una serie adicional la quita. No hay «No la hice»: al finalizar, lo no marcado queda como no realizado.
- **Sin parpadeo:** registrar una serie se guarda en segundo plano (no bloquea la pantalla ni la navegación y no se cancela al salir); la casilla cambia al instante y vuelve atrás si falla.
- **Músculo, equipamiento e instrucciones:** cada ejercicio del entrenamiento incluye `target`, `equipment` e `instructions`, leídos del catálogo al consultar. «Cómo se hace» (menú ⋮ del ejercicio, también en solo lectura) muestra las instrucciones en un diálogo; el dataset no trae imágenes.
- **Retomar desde la navegación:** con un entrenamiento en curso aparece un botón circular en el centro de la barra inferior (flotante) y «Retomar entrenamiento» en la lateral. La navegación consulta `me/workouts/today` al cambiar de pantalla.

### Gráficas de progreso

- En el detalle de cada ejercicio, una línea por entrenamiento con la métrica elegida: peso máximo, 1RM estimado o volumen; repeticiones si no lleva peso, tiempo si se mide por tiempo. El eje horizontal respeta las fechas.
- SVG propio, sin librerías. Al pasar el puntero o el dedo, una guía vertical marca el entrenamiento más cercano; la tabla de abajo sigue teniendo todos los valores.
- Color de la línea `--color-series` (`#1a7f5a` claro, `#5cb532` oscuro), validado contra cada fondo; el verde de marca claro se leía gris.
- Período: último mes, 3 meses (por defecto), 6 meses, 1 año o todo, contado desde hoy. Con más de 30 puntos se dibuja solo la línea y el punto aparece al pasar el puntero.
- Hacen falta dos entrenamientos o más en el período; si no, se explica por qué no hay gráfica. La ve también el entrenador en el seguimiento del alumno.

### Navegación del alumno

- **Barra:** Inicio, el botón circular para retomar (solo con un entrenamiento en curso) y Progreso. «Entrenadores» sale de la barra: si el alumno no tiene entrenador, el inicio muestra la tarjeta para elegirlo.
- **Progreso** reúne dos pestañas, «Ejercicios» (US-017) y «Entrenamientos» (US-016). Los programas anteriores (US-014) quedan en un enlace chico al final de Progreso.
- **Perfil** (avatar o engranaje): entrenador y apariencia. «Finalizar vinculación» se muestra solo ahí, como enlace discreto con confirmación; el inicio ya no muestra al entrenador asignado.
- Repetir una rutina: se puede cualquier día; solo se impide completarla dos veces el mismo día y tener dos entrenamientos en curso.

### Récords personales (PR)

- **Regla:** hay PR en un ejercicio cuando un entrenamiento finalizado supera el mayor peso de todos los finalizados anteriores (orden por inicio). Las repeticiones no importan, igualar no cuenta y la primera vez que se hace un ejercicio tampoco. Se calcula de las series guardadas; no hay columnas nuevas.
- **Dónde se ve:** en «Progreso» el peso máximo pasa a llamarse PR; cada ejercicio del entrenamiento trae `previousBestWeightKg` (subconsulta en `find`), y la pantalla muestra «PR 80 kg» en el plan y una insignia en cada serie realizada que lo supera; el reporte cuenta los PR y muestra el nuevo peso; el historial trae `personalRecords` por entrenamiento, calculado con `personalRecordCounts` sobre las mismas series que usa el progreso.

### Catálogo en castellano (migración 018)

- Grupo muscular, músculo principal y equipamiento del dataset se tradujeron con una tabla fija (`EXERCISE_DETAIL_TRANSLATIONS`). La migración solo cambia los valores que siguen en inglés en los ejercicios del dataset, así no pisa ediciones del administrador. `data/exercises.json` tiene los mismos valores, así una instalación nueva ya sale traducida. Los nombres siguen en inglés.

## Historial de entrenamientos (etapa 6, US-016)

- **Sin cambios de esquema.** Se lee `workouts`, `workout_exercises` y `workout_sets` tal como los dejó la etapa 5.
- **Qué entra en el historial:** los entrenamientos finalizados del alumno de la sesión, del más reciente al más antiguo (`started_at`, y a igualdad, `id`). El que está en curso no aparece: se retoma desde «Mi plan».
- Incluye los entrenamientos de programas finalizados o eliminados y de planes eliminados, porque cada entrenamiento conserva su copia de la rutina.
- **Resumen por entrenamiento:** fecha, rutina (nombre y día), estado, duración y series. `doneSets` y `prescribedSets` cuentan solo las series prescritas; las adicionales realizadas se informan aparte en `extraSets`. Las series se cuentan en una subconsulta agrupada para no multiplicar filas.
- **API:** `GET users/me/workouts/history` (alumno). Se declara antes de `GET users/me/workouts/:id` para que «history» no se tome como identificador. El detalle reutiliza `GET users/me/workouts/:id`, que ya devolvía entrenamientos cerrados en solo lectura.
- **Interfaz:** botón «Entrenamientos» en «Mi plan». El listado (`#my-workouts`) y el detalle (`#my-workouts/:id`) reutilizan la pantalla del entrenamiento de la etapa 5, que muestra en solo lectura los cerrados, con su comentario y la duración. `WorkoutHistoryPanel` recibe cómo cargar los datos, así lo reutiliza el entrenador (US-008).

## Progreso del alumno (etapa 6, US-017)

- **Sin cambios de esquema.** Se calcula al consultar, con las series `done` de los entrenamientos finalizados del alumno. El entrenamiento en curso no cuenta hasta cerrarse.
- **Agrupación:** por `exercise_id` del catálogo y, dentro de cada ejercicio, por entrenamiento (del más antiguo al más reciente). El nombre y el tipo de medida que se muestran son los del entrenamiento más reciente.
- **Las series adicionales cuentan:** son peso efectivamente levantado. Solo el cumplimiento (US-021) las excluye.
- **Métricas por entrenamiento:** series realizadas, repeticiones totales, peso máximo, 1RM estimado, volumen (repeticiones × peso) y, en ejercicios por tiempo, la mayor duración. Por ejercicio se informan las mejores marcas de todos los entrenamientos.
- **1RM estimado:** fórmula de Epley, peso × (1 + repeticiones / 30), redondeada a dos decimales. Con 1 repetición es el mismo peso levantado (punto H). Sin peso o sin repeticiones no hay estimación.
- **Dónde vive la lógica:** el cálculo es una función pura del dominio (`workout-progress.ts`, `buildProgress`). El repositorio solo devuelve las series; así el mismo cálculo sirve al entrenador (US-008).
- **API:** `GET users/me/workouts/progress` (alumno), declarado antes de `:id`.
- **Interfaz:** botón «Progreso» en «Mi plan». El listado de ejercicios (`#my-progress`) muestra la marca principal y su variación desde el primer entrenamiento. La evolución de un ejercicio (`#my-progress/:exerciseId`) muestra las marcas y una tabla por entrenamiento. `ProgressPanel` recibe cómo cargar los datos, igual que el historial.

## Reporte al finalizar el entrenamiento

- **Regla de negocio:** «al final de cada entrenamiento se entrega un reporte del volumen cargado, duración, PRs y más».
- **Sin cambios de esquema ni de API:** el reporte se calcula en el frontend con el entrenamiento que devuelve `POST …/complete` (función pura `workoutReport` en `workouts.ts`).
- **Contenido:** «¡Entrenamiento finalizado!», duración en minutos (redondeada; menos de un minuto se muestra «< 1»), volumen total (repeticiones × peso de las series realizadas con peso, incluidas las adicionales, igual que en US-017), series realizadas sobre el total de series y un cuadro por ejercicio con cada serie realizada como «60 kg × 8». Los ejercicios por duración no suman volumen.
- **Interfaz:** aparece al finalizar (no al descartar), en el mismo diálogo de la confirmación. «Cerrar» lleva de vuelta a «Mi plan».
- **Pendiente:** los PRs.

## Seguimiento del alumno por el entrenador (etapa 6, resto de US-008)

- **Qué se agregó:** el entrenador vinculado ve los entrenamientos realizados del alumno (listado y detalle) y su progreso, con las mismas lecturas y cálculos que ve el alumno (US-016 y US-017). La lista de alumnos y su plan ya estaban hechos.
- **Acceso:** el caso de uso `StudentTracking` verifica en cada consulta que el entrenador de la sesión sea el asignado al alumno (`findAssignment`), como `TrainingPlans`. Sin vínculo responde 403; al desvincularse se pierde el acceso. Alumno y administrador reciben 403 por rol.
- **Entrenamiento en curso:** no se muestra al entrenador (404) hasta que se finalice.
- **API (entrenador):** `GET users/students/:studentId/workouts`, `GET users/students/:studentId/workouts/progress` y `GET users/students/:studentId/workouts/:id`. Las sirve `StudentWorkoutsController`, en el módulo de entrenamientos y con el middleware de sesión.
- **Interfaz:** en la ficha del alumno, debajo de la cabecera, «Entrenamientos realizados» (`#workouts/:studentId[/:workoutId]`) y «Progreso» (`#progress/:studentId[/:exerciseId]`). Se reutilizan `WorkoutHistoryPanel`, `ProgressPanel` y `WorkoutPanel`, que ahora recibe de dónde cargar el entrenamiento. El cliente del entrenador (`student-tracking.ts`) tiene sus propios mensajes de error.
- **Ajustes al historial (US-016):** el detalle muestra la fecha del entrenamiento y el listado usa el singular «1 adicional».

## Cumplimiento de los alumnos (etapa 7, US-021)

- **Sin cambios de esquema.** Se calcula al consultar con las series prescritas (`set_number <= set_count`) de los entrenamientos finalizados. Las adicionales no entran.
- **Cumplimiento de una serie (0 a 1):** una serie `not_done` (o que quedó `pending`) vale 0. Una realizada vale la menor proporción alcanzada entre lo indicado: repeticiones o duración y, si hay peso indicado, peso. Cada proporción tiene tope 1, así que superar lo indicado no compensa otra serie. Si el ejercicio no tiene nada medible indicado, una serie realizada vale 1.
- **Agregación:** el porcentaje de un ejercicio, de un entrenamiento y del período es el promedio de sus series prescritas (cada serie pesa lo mismo), redondeado a entero. Un alumno sin entrenamientos en el período no tiene porcentaje (`null`); no se toma como 0 %.
- **Período:** últimos 7, 30 o 90 días hasta hoy inclusive (`Clock`), por `workout_date`. Por defecto 30. Otro valor responde 400.
- **Dónde vive la lógica:** función pura del dominio (`workout-compliance.ts`). El caso de uso `TrainerCompliance` arma el período y verifica el vínculo: el listado usa `findAssignedByTrainer` y el detalle, `findAssignment` (403 sin vínculo).
- **API (entrenador):** `GET users/me/compliance?days=` (todos sus alumnos) y `GET users/students/:studentId/workouts/compliance?days=` (detalle por entrenamiento y ejercicio).
- **Interfaz:** «Cumplimiento» en el inicio del entrenador (`#compliance`). Ordena primero a quien necesita atención: sin entrenamientos y luego de menor a mayor porcentaje. El detalle (`#compliance/:studentId`, también desde la ficha del alumno) lista cada entrenamiento con el porcentaje por ejercicio y abre el entrenamiento. El período elegido se recuerda en `sessionStorage`.

## Métricas de asistencia (etapa 8, US-022)

- **Sin migración nueva.** Se confirmó que `workouts.started_at` alcanza como registro de asistencia de alumnos, así que no se agregó la migración 016. La asistencia de entrenadores sigue pendiente y el reporte lo aclara.
- **Qué es una asistencia:** un alumno en un día de calendario (`workout_date`), aunque inicie más de un entrenamiento. Solo cuentan los entrenamientos finalizados: uno en curso todavía no cuenta y uno descartado no queda registrado. *(Desde la migración 017.)* Se filtra por `role = 'student'`.
- **Franja horaria:** la del primer inicio del día (punto H). La hora se calcula en la zona del gimnasio con `Clock.hourOf` (Intl), sin depender de las tablas de zonas horarias de MySQL. Franjas de 2 horas dentro del horario del gimnasio (8 a 22): 08–10, 10–12, 12–14, 14–16, 16–18, 18–20 y 20–22 h. Un inicio fuera del horario cuenta en la primera o la última franja.
- **Período:** `from` y `to` (AAAA-MM-DD, inclusive), de hasta 366 días. Por defecto, los últimos 28 días hasta hoy. Inválido responde 400 con `fieldErrors`.
- **Reporte:** totales (asistencias y alumnos distintos), una fila por semana de lunes a domingo recortada al período (también las vacías) y una grilla de día de la semana por franja. Con 0 asistencias la interfaz muestra «Sin asistencias en el período».
- **Dónde vive la lógica:** función pura del dominio (`attendance.ts`, `buildAttendanceReport`). El caso de uso `AttendanceMetrics` convierte el primer inicio en hora local.
- **API (administrador):** `GET users/attendance?from=&to=`.
- **Interfaz:** «Asistencia» en el inicio del administrador, con selector de fechas y atajos (4 semanas, 3 meses). Muestra los totales, la franja de mayor concurrencia, la tabla semanal con barras y la grilla sombreada por intensidad.
- **Ocupación (US-027):** el mismo endpoint suma, por día de la semana y franja, el promedio de alumnos distintos entrenando en ese momento (según `started_at` y `ended_at`, dividido por la cantidad de días de ese tipo en el período) y la duración promedio de los entrenamientos finalizados. Un entrenamiento que termina justo a las 10:00 no ocupa la franja 10–12. También por hora (8 a 22) para un gráfico de barras por día de la semana, con la misma escala para todos los días. La grilla por franja queda plegada debajo y alterna entre Ocupación y Llegadas.
- **Tests:** el helper `test/helpers/tracking-app.cjs` usa por defecto un `routine_id` alto y aleatorio, para no chocar con la restricción de una rutina completada por día.

## Avisos de vencimiento de programas (etapa 8, US-023)

- **Lo que ya estaba:** un programa vencido sigue activo hasta que el entrenador lo renueva o lo finaliza (US-010). Esta etapa agrega los avisos.
- **Módulo nuevo `notifications`:** sin tablas ni migraciones. Los avisos se calculan al consultar con la fecha del gimnasio (`Clock`), así que siempre reflejan el día actual sin tareas programadas. Desaparecen solos al renovar o finalizar el programa, o al desvincularse el alumno.
- **Patrón Strategy (SOLID):** cada regla extiende la abstracción `ExpiryRule` y decide si un programa merece aviso.
  - `ExpiredProgramRule` avisa cuando el programa ya venció y sigue activo.
  - `ExpiringSoonRule(7)` avisa cuando vence dentro de los próximos 7 días, hoy incluido.
  - El caso de uso `ExpiryAlerts` recibe la lista de reglas por inyección (`EXPIRY_RULES`) y solo conoce la abstracción (inversión de dependencias).
  - Para sumar una regla se agrega una clase y se la registra en el módulo, sin modificar el caso de uso (abierto/cerrado).
  - Cada programa recibe a lo sumo un aviso: el de la primera regla que aplica.
- **Alcance:** programas activos y no eliminados, de planes vigentes de los alumnos vinculados al entrenador de la sesión. Se ordenan primero los vencidos (los más atrasados arriba) y después los próximos a vencer.
- **API (entrenador):** `GET users/me/alerts`.
- **Interfaz:** «Avisos de vencimiento» en el inicio del entrenador, con el alumno, el programa, la fecha y la acción sugerida. Cada aviso abre el programa, donde se renueva o se finaliza. Sin avisos, la sección no se muestra.

## Detalles definidos a criterio técnico (punto H)

Los marcados como pendientes se aplicarán en la etapa correspondiente.

- La clave foránea de los entrenamientos al catálogo de ejercicios es RESTRICT: US-018 impide borrar un ejercicio usado en rutinas o entrenamientos. *(Aplicado en la migración 015.)*
- Los ejercicios de una rutina se ordenan por id, sin columna de posición. La copia de rutinas al renovar respeta ese orden.
- Con 1 repetición, el 1RM es el mismo peso levantado. *(Aplicado en US-017.)*
- Cada asistencia (alumno + día) se ubica en la franja horaria de su primer inicio. *(Aplicado en US-022.)*
- Un alumno sin entrenador vinculado puede seguir entrenando con su programa activo hasta su fecha de fin, inclusive. Después no: nadie lo renovaría y quedaría activo y vencido para siempre. Con entrenador, la fecha de fin no bloquea. Código de conflicto: `program-ended`.

## Estado actual y próximos pasos

Estado al cierre de la etapa 8 (15/12/2026).

### Historias de usuario

- **Completas:** US-001 a US-023. US-015 incluye el comentario general y el comentario por ejercicio (migración 016).
- **Pendiente fuera del alcance de las historias:** la asistencia de entrenadores. US-022 informa solo la de alumnos y no se agregó la migración 016.

Los criterios de US-010, US-013, US-014 y US-021 se ajustaron al comportamiento implementado:

- **US-010:** un programa inactivo se puede modificar por completo; uno activo, salvo su fecha de inicio; uno finalizado es de solo lectura.
- **US-013:** todas las series de un ejercicio comparten las mismas indicaciones (repeticiones o duración, peso, RIR y descanso). Se configura la cantidad de series, no cada serie por separado. US-015 y US-021 registran y comparan cada serie realizada contra esa prescripción común.
- **US-014:** el historial del alumno muestra los programas finalizados (y los eliminados después de activarse). Un inactivo todavía no empezó, así que no forma parte del historial.
- **US-021:** cada serie vale la menor proporción entre lo realizado y lo prescrito en repeticiones (o duración) y en peso, cada una con tope de 100 %. Superar lo indicado no compensa lo que falta, porque cumplir es llegar a las repeticiones y al peso indicados.

Con la etapa 5 quedaron probados los criterios que dependían de los entrenamientos:

- **US-009 y US-010:** al eliminar un plan o un programa se conservan los entrenamientos realizados.
- **US-011:** solo se pueden iniciar rutinas listas.

### Etapas 6 a 8

Están descriptas en sus secciones: historial (US-016), progreso (US-017), seguimiento por el entrenador (US-008), cumplimiento (US-021), asistencia (US-022) y avisos de vencimiento (US-023). Ninguna cambió el esquema: todas leen `workouts`, `workout_exercises`, `workout_sets` y la planificación.

### Puesta en marcha y pruebas

1. **Base de datos:** levantar MySQL con Docker (`compose.yaml`). En `backend`, correr `npm run db:migrate`; aplica las migraciones pendientes, incluidas de la 011 a la 018 (las etapas 6 a 8 no agregan migraciones; la 016 y la 017 son el comentario por ejercicio y el descarte de US-015, y la 018 traduce el catálogo). Todas se pueden volver a correr si se interrumpen.
2. **Backend:**
   - `npm test` compila y corre `test/*.test.cjs` contra la base de desarrollo, un archivo por vez (`--test-concurrency=1`); tarda unos 3 a 4 minutos. Los tests de seguimiento comparten `test/helpers/tracking-app.cjs`.
   - Las cuentas de prueba usan el dominio `@example.test` y se borran al terminar.
   - La compilación reemplaza `dist`: si el servidor de desarrollo estaba corriendo, hay que volver a levantarlo con `npm run start:dev`.
3. **Frontend:** en `frontend`, `npx tsc --noEmit -p .` y `node --test test/*.test.mjs`. Node solo importa los archivos `.ts`, así que la lógica que se quiera probar va en `.ts` y no en componentes `.tsx`.

### Pendientes técnicos

- El middleware de sesión se registra por separado en cada módulo (`forRoutes`). Un controlador nuevo que no se agregue ahí responde 401. A futuro conviene aplicarlo una sola vez para todo `users/*` desde `AppModule`.
- El registro de alumnos (`POST users/students`) no tiene límite de intentos. A futuro se le puede poner el mismo `ThrottlerGuard` que usa el login.
- Despliegue: las direcciones `http://127.0.0.1:3000` (17 archivos del frontend) y `http://127.0.0.1:5173` (CORS en `main.ts` y control de origen en `session.middleware.ts`) están fijas en el código. Antes de desplegar hay que leerlas de la configuración.
- Cobertura: no hay un script que la mida. Hace falta para informar el OKR de cobertura del backend (≥ 70 %).

### Convenciones para seguir

- **Arquitectura hexagonal por módulo:** `domain`, `application`, `infrastructure` y `presentation`.
  - Los repositorios son abstractos en el dominio y se implementan con TypeORM `EntitySchema`; los providers se registran con `useFactory` en el módulo.
  - Los controladores traducen los errores: estado o conflicto → 409, dato inválido → 400, no encontrado → 404, sin acceso → 403, cualquier otro → 500 genérico.
- **Escrituras concurrentes:** se hacen dentro de transacciones, bloqueando el plan o el programa (`withPlan`, `lockProgram`).
- **Fechas:** siempre a través de `Clock`, con la zona horaria de Buenos Aires.
- **Migraciones:** van en `backend/src/infrastructure/database/migrations` con `transaction = false`, se registran en `database.module.ts` y consultan `information_schema` antes de cada paso para poder retomarse.
- **Tests por etapa:** cada etapa incluye tests de dominio, de casos de uso y HTTP con MySQL.
- **Documentación:** cada decisión técnica nueva se agrega a este documento, en la sección de su etapa.

## Desempeño de los entrenadores (US-028)

- **Sin cumplimiento:** se descartó mostrar el cumplimiento (US-021) al administrador; mide cómo se hizo lo indicado, no la carga del entrenador.
- **Activo:** el alumno finalizó un entrenamiento en los últimos 7 días (`INACTIVE_DAYS`). Inactivos = vinculados − activos. Es el estado de hoy, sin período.
- **Programa vencido:** el programa activo del alumno tiene fecha de fin anterior a hoy. «Mis alumnos» del entrenador también lo marca.
- **API (administrador):** `GET users/trainer-accounts` suma `activeStudents` y `expiredPrograms`; `GET users/trainer-accounts/:id` devuelve además `pendingRequests` y los alumnos vinculados. Solo consulta: no expone notas privadas.
- **Interfaz:** cada fila de «Entrenadores» abre la ficha (`#trainers/<id>`), con tarjetas, los alumnos que necesitan atención y el resto plegado.

## Actividad de los alumnos (US-029)

- **Sin período:** muestra el estado de hoy. «Cuántos entrenaron en el período» ya lo da Asistencia («Alumnos distintos»).
- **Criterios:** activo = entrenó en los últimos 7 días; inactivo = entrenó alguna vez pero no en los últimos 7 días; en riesgo de abandono = 14 días o más sin entrenar. Se excluyen las cuentas deshabilitadas.
- **API (administrador):** `GET users/attendance/students`.
- **Interfaz:** «Asistencia» pasa a «Reportes», con pestañas Asistencia (`#attendance`) y Alumnos (`#student-activity`).

## Uso del equipamiento (US-030)

- **Un uso = un ejercicio realizado** (al menos una serie hecha) de un entrenamiento finalizado. Dos ejercicios con barra en el mismo entrenamiento suman 2; las series no suman.
- **Solo equipamiento que se compra:** se excluyen «Peso corporal», «Con lastre» y «Asistido».
- **Horario:** la hora de la primera serie hecha del ejercicio (`workout_sets.recorded_at`); si no tiene, el inicio del entrenamiento. Por hora de 8 a 22, como la ocupación.
- **API (administrador):** `GET users/attendance/equipment?from=&to=`, con el mismo período que Asistencia.
- **Interfaz:** pestaña Equipamiento en Reportes (`#equipment-usage`): ranking con barras horizontales; al tocar un equipo se despliega su gráfico por hora. El selector de período y el gráfico por hora se comparten con Asistencia.
- **Deuda técnica:** «Máquina» agrupa máquinas distintas (ver `pendientes.md`).
