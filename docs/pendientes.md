# Pendientes

Lista de trabajo pendiente. Cada punto se borra al resolverlo; si al resolverlo se toma una decisión técnica, se anota en [decisiones-tecnicas.md](decisiones-tecnicas.md).

## Implementación (historias ya escritas en el informe)

1. ✅ **US-024 – Avisos de seguimiento:** solicitudes pendientes, alumnos sin programa activo y alumnos inactivos (7 días). Reorganizar el inicio del entrenador con los avisos arriba.
2. ✅ **US-025 – Catálogo de consulta:** de solo lectura para el entrenador, con búsqueda, filtros y «Cómo se hace». Barra del entrenador: Inicio, Alumnos y Catálogo.
3. ✅ **US-008 – Comentarios destacados:** que se note en la lista de entrenamientos del alumno cuáles tienen comentarios, y destacarlos en el detalle.
4. ✅ **US-010 – Copiar un programa:** activo o finalizado, al mismo alumno, como programa inactivo con nombre y período nuevos. Reutiliza la copia de rutinas de «Renovar».
5. ✅ **US-026 – Notas privadas:** lleva migración.

## Mejoras

### Frontend

- ✅ **Programas del entrenador:** separarlos por estado (activo, inactivos, finalizados). Hoy salen en una sola lista y el programa vigente se pierde entre los demás.
- ✅ **Navegación del administrador:** sus pantallas no se guardan en la dirección (`#…`), así que al recargar vuelve al inicio, y «Asistencia» no figura en el menú lateral.
- **Avisos del entrenador:** funcionan, pero cuesta entender qué se está leyendo. Rediseñar la lista (agrupar por tipo, títulos más claros).
- **Jerarquía de las pantallas:** el diseño no deja claro qué es lo principal de cada página.
- **Nombres de los ejercicios en castellano** y con mayúsculas correctas (1324 nombres). Criterio a definir: castellano completo o respetar la jerga del gimnasio.

### Backend

- ✅ **Inicio y fin de los entrenamientos en las métricas del administrador:** resuelto con la ocupación y la duración promedio (US-027).
- **Deuda técnica — «Máquina» genérico (US-030):** el catálogo agrupa 81 ejercicios de máquinas distintas bajo el equipamiento «Máquina», así que el reporte de uso del equipamiento no dice qué máquina se usa. Para eso el catálogo tendría que guardar el nombre de cada máquina.

## Decisiones abiertas

- **Ficha del alumno:** datos que carga el propio alumno (objetivo, experiencia, días disponibles, lesiones o condiciones). Las lesiones son datos de salud (sensibles según la ley 25.326). Queda a definir con la idea del grupo.

## Informe

- **Regla de negocio del alumno sin entrenador:** el informe dice que necesita un entrenador vinculado para registrar entrenamientos. Cambió: puede entrenar con su programa activo hasta su fecha de fin.
- **Estimaciones:** completar el esfuerzo real de las filas nuevas y recalcular el TOTAL y los KR 3, 4 y 5 (hoy cuentan 38 tareas).
- **Métricas (OKR):** faltan los resultados de los KR 1, 2, 6, 7, 8, 9 y 10 (pruebas exitosas, reglas críticas cubiertas, historias y criterios implementados, despliegues con prueba de humo, cobertura del backend y deuda técnica documentada). Medir al final, cuando el código esté cerrado.
- **Secciones que las estimaciones mencionan y el informe no tiene:** Testing, Deuda técnica, Registro de uso de IA y Retrospectiva.
- **Despliegue:** la tabla de estimaciones habla de Vercel, Render y Railway con prueba de humo; confirmar que esté hecho con la versión actual.
- **Sección «Notas»:** revisar si va en la entrega.
