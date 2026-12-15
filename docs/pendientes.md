# Pendientes

Lista de trabajo pendiente. Cada punto se borra al resolverlo; si al resolverlo se toma una decisión técnica, se anota en [decisiones-tecnicas.md](decisiones-tecnicas.md).

## Historias de usuario incompletas

- **Reporte al final del entrenamiento:** la regla de negocio «al final de cada entrenamiento se entrega un reporte del volumen cargado, duración, PRs y más» no está implementada. Los criterios de US-017 se cumplen (el volumen por entrenamiento está en la tabla de progreso).

## Correcciones al informe

- **US-014**, criterio «Consultar planificación anterior»: «Given: el alumno tiene programas finalizados. When: consulta su historial de planificación. Then: el sistema permite visualizar la información de esos programas sin modificarlos.»
- **US-021**, criterio «Calcular el porcentaje de cumplimiento», Then: «cada serie vale la menor proporción entre lo realizado y lo prescrito en repeticiones (o duración) y en peso, cada una con un máximo del 100 %; el porcentaje del entrenamiento es el promedio de sus series.»
- **US-022:** el informe incluye la asistencia de entrenadores; se decidió informar solo la de alumnos.
- **Contradicciones internas** (el código sigue a la US):
  - Las reglas de negocio dicen que los programas inactivos no se modifican; US-010 permite modificar inactivos y activos.
  - El lenguaje ubicuo dice que las series de un ejercicio pueden tener valores distintos; US-013 dice que comparten la misma indicación.

## A definir

- **Salidas anormales del Event Storming** (relacionadas con las decisiones pendientes de la etapa 5 en decisiones-tecnicas.md):
  - Un entrenamiento cancelado sin series no debería quedar en el historial ni en las métricas; hoy un abandonado siempre queda.
  - Un entrenamiento que sigue en curso al cambiar el día debería cerrarse solo; hoy queda en curso hasta que el alumno lo cierre.

## Mejoras

### Frontend

- **Programas del entrenador:** separarlos por estado (activo, inactivos, finalizados). Hoy salen en una sola lista y el programa vigente se pierde entre los demás.
- **Jerarquía de las pantallas:** el diseño no deja claro qué es lo principal de cada página.
- **Pantalla del entrenamiento:** más compacta y fácil de usar, sin información repetida. El tiempo del entrenamiento y el del descanso tienen que quedar fijos y visibles todo el tiempo.
- **Gráficas de progreso:** obligatorias, para ver la mejora de cada ejercicio.
- **Contenido de «Progreso»:** revisar si muestra datos innecesarios.
- **Acceso a «Progreso»:** pasarlo a la barra lateral.
- **Navegación del administrador:** sus pantallas no se guardan en la dirección (`#…`), así que al recargar vuelve al inicio, y «Asistencia» no figura en el menú lateral.

### Backend

- **Inicio y fin de los entrenamientos en las métricas del administrador:** necesario. Cada entrenamiento ya guarda `started_at` y `ended_at`, pero las métricas de asistencia (US-022) solo usan el primer inicio del día. Falta definir qué quiere ver el administrador (por ejemplo, permanencia en el gimnasio u ocupación por franja horaria).

## Historias nuevas

- Escribir las historias de usuario de las mejoras y del reporte al final del entrenamiento.
