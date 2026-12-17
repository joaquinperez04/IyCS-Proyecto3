# Despliegue

GymHelper se despliega como **un solo servicio**: el backend (NestJS) sirve también el frontend compilado. Así la aplicación y la API comparten el origen, y la cookie de sesión (`SameSite=Strict`) funciona sin configurar CORS entre dominios.

Se necesitan:

- un servicio web con Node.js 24 o superior (por ejemplo, un Web Service de Render);
- una base MySQL 8 accesible desde ese servicio (por ejemplo, Aiven for MySQL o TiDB Cloud Serverless).

## 1. Base de datos

Crear la base en el proveedor y anotar host, puerto, nombre de la base, usuario y contraseña. Si el proveedor entrega un certificado CA propio (Aiven lo hace), copiar su contenido para `DB_SSL_CA`.

## 2. Servicio web

| Campo | Valor |
|---|---|
| Root directory | *(vacío, la raíz del repositorio)* |
| Build command | `cd frontend && npm ci --include=dev && npm run build && cd ../backend && npm ci --include=dev && npm run build` |
| Start command | `cd backend && node dist/infrastructure/database/migrate.js && node dist/main.js` |
| Health check path | `/health` |

El comando de inicio aplica las migraciones pendientes antes de levantar el servidor.

`--include=dev` es necesario porque, con `NODE_ENV=production`, `npm ci` omite las dependencias de desarrollo (compilador de Nest, TypeScript y Vite).

## 3. Variables de entorno

| Variable | Valor |
|---|---|
| `NODE_ENV` | `production` (activa la cookie segura y escucha en `0.0.0.0`) |
| `APP_ORIGIN` | URL pública del servicio, sin barra final. Ejemplo: `https://gymhelper.onrender.com` |
| `DB_HOST`, `DB_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` | Datos de la base |
| `DB_SSL` | `true` |
| `DB_SSL_CA` | *(opcional)* Certificado CA en formato PEM. Se puede pegar en una línea con `\n` en lugar de saltos de línea. |
| `SESSION_SECRET` | Valor aleatorio de al menos 32 caracteres, distinto del usado en desarrollo |
| `APP_TIME_ZONE` | `America/Argentina/Buenos_Aires` |
| `NODE_VERSION` | `24` (versión de Node.js que usa Render) |
| `INITIAL_ADMIN_EMAIL`, `INITIAL_ADMIN_PASSWORD` | Administrador inicial; usar una contraseña nueva, no la de desarrollo |

`PORT` lo define el hosting; no hace falta configurarlo.

Opcionales: `HOST` (por defecto `0.0.0.0` en producción y `127.0.0.1` en desarrollo) y `FRONTEND_DIST` (por defecto `frontend/dist`).

## 4. Carga inicial

La primera vez, cargar el catálogo de ejercicios y el administrador inicial. Se puede hacer desde una computadora del equipo, con un `backend/.env` temporal que apunte a la base de producción (incluidas `DB_SSL` y `DB_SSL_CA`):

```
cd backend
npm run db:import-exercises
npm run db:seed
```

Después, volver a dejar `backend/.env` apuntando a la base local.

## 5. Prueba de humo

1. `GET https://<servicio>/health` responde `{"status":"ok"}`.
2. La página principal carga y permite iniciar sesión como administrador.
3. Registrar un alumno, iniciar sesión con él y cerrar sesión.

## Desarrollo local

No cambia nada: sin `APP_ORIGIN`, el backend acepta el origen de Vite (`http://127.0.0.1:5173`) y el frontend en desarrollo llama a `http://127.0.0.1:3000`. Para apuntar el frontend a otro backend, definir `VITE_API_URL` al compilarlo.

## Limitaciones de los planes gratuitos

- El servicio se suspende tras un período sin uso y la primera visita posterior tarda en responder.
- El cierre automático de entrenamientos inactivos se ejecuta dentro del servidor, así que no corre mientras el servicio está suspendido y se pone al día al reactivarse.
