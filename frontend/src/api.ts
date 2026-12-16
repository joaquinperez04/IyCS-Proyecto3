/**
 * Dirección base del backend.
 * - Desarrollo (Vite) y pruebas: el servidor local en 127.0.0.1:3000.
 * - Producción: el mismo origen que sirve la aplicación, salvo que VITE_API_URL indique otro.
 */
export const apiBaseUrl: string = (import.meta.env?.VITE_API_URL as string | undefined)?.replace(/\/+$/, '')
  ?? (import.meta.env?.PROD ? '' : 'http://127.0.0.1:3000');
