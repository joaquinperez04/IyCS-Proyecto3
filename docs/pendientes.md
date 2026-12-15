# Pendientes

Lista de trabajo pendiente. Cada punto se borra al resolverlo; si al resolverlo se toma una decisión técnica, se anota en [decisiones-tecnicas.md](decisiones-tecnicas.md).

## Récords personales (PR)

- **Definición:** el PR de un ejercicio es el peso máximo levantado, sin importar las repeticiones. Se calcula de la historia de series; no hace falta guardar nada nuevo.
- **Dónde mostrarlo** (a futuro):
  - en «Progreso», el PR de cada ejercicio;
  - en «Mis entrenamientos», qué entrenamientos tuvieron un PR (conviene ordenar antes el frontend);
  - en el reporte al finalizar, si se hizo un PR.

## Correcciones al informe

- **US-014**, criterio «Consultar planificación anterior»: «Given: el alumno tiene programas finalizados. When: consulta su historial de planificación. Then: el sistema permite visualizar la información de esos programas sin modificarlos.»
- **US-021**, criterio «Calcular el porcentaje de cumplimiento», Then: «cada serie vale la menor proporción entre lo realizado y lo prescrito en repeticiones (o duración) y en peso, cada una con un máximo del 100 %; el porcentaje del entrenamiento es el promedio de sus series.»
- **US-022:** el informe incluye la asistencia de entrenadores; se decidió informar solo la de alumnos. Además, solo cuentan los entrenamientos finalizados.
- **US-015 y US-016:** ya no existe abandonar. Un entrenamiento se finaliza (con al menos una serie realizada) o se descarta (se borra y no queda registro); sin actividad durante 3 horas se cierra solo. El historial muestra solo finalizados.
- **Contradicciones internas** (el código sigue a la US):
  - Las reglas de negocio dicen que los programas inactivos no se modifican; US-010 permite modificar inactivos y activos.
  - El lenguaje ubicuo dice que las series de un ejercicio pueden tener valores distintos; US-013 dice que comparten la misma indicación.

## Mejoras

### Frontend

- **Programas del entrenador:** separarlos por estado (activo, inactivos, finalizados). Hoy salen en una sola lista y el programa vigente se pierde entre los demás.
- **Jerarquía de las pantallas:** el diseño no deja claro qué es lo principal de cada página.
- **Nombres de los ejercicios en castellano** y con mayúsculas correctas (1324 nombres). Criterio a definir: castellano completo o respetar la jerga del gimnasio.
- **Historial en la barra inferior:** idea para más adelante.
- **Gráficas de progreso:** obligatorias, para ver la mejora de cada ejercicio.
- **Contenido de «Progreso»:** revisar si muestra datos innecesarios.
- **Acceso a «Progreso»:** pasarlo a la barra lateral.
- **Navegación del administrador:** sus pantallas no se guardan en la dirección (`#…`), así que al recargar vuelve al inicio, y «Asistencia» no figura en el menú lateral.

### Backend

- **Inicio y fin de los entrenamientos en las métricas del administrador:** necesario. Cada entrenamiento ya guarda `started_at` y `ended_at`, pero las métricas de asistencia (US-022) solo usan el primer inicio del día. Falta definir qué quiere ver el administrador (por ejemplo, permanencia en el gimnasio u ocupación por franja horaria).

## Historias nuevas

- Escribir las historias de usuario de las mejoras y del reporte al final del entrenamiento.
