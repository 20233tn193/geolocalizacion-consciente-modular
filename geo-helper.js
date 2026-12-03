// =============================================================================
// geo-helper.js
// Módulo reutilizable de geolocalización en Vanilla JS (sin librerías externas).
// Encapsula navigator.geolocation y la consulta de permisos dentro de Promesas
// para que cualquier función de la PWA pueda pedir coordenadas sin duplicar código.
// REGLA: cero async/await → solo new Promise(), .then() y .catch().
// =============================================================================

/**
 * Convierte el código numérico de un GeolocationPositionError
 * en un mensaje legible en español para mostrar al usuario.
 * @param {GeolocationPositionError} error - Objeto de error de la Geolocation API.
 * @returns {string} Mensaje amigable según el tipo de fallo.
 */
function traducirErrorGeolocalizacion(error) {
  // Evaluamos el código del error (1, 2 o 3) para elegir el mensaje correcto.
  switch (error.code) {
    // Caso 1: el usuario (o el sistema) bloqueó el permiso de ubicación.
    case 1: // error.PERMISSION_DENIED
      // Indicamos el Plan B: ingresar la zona a mano.
      return 'Permiso de ubicación denegado. Puedes ingresar tu zona manualmente.';
    // Caso 2: el hardware/red no pudo fijar una posición (sin GPS, sin Wi-Fi, etc.).
    case 2: // error.POSITION_UNAVAILABLE
      return 'No fue posible determinar tu ubicación (señal GPS o Wi-Fi no disponible).';
    // Caso 3: se agotó el tiempo (TIMEOUT) antes de obtener coordenadas.
    // Muy común en laptops sin chip GPS si se fuerza enableHighAccuracy: true.
    case 3: // error.TIMEOUT
      return 'Se agotó el tiempo de espera intentando obtener las coordenadas.';
    // Cualquier otro código desconocido cae aquí.
    default:
      return 'Ocurrió un error inesperado al consultar la ubicación.';
  }
}

/**
 * Lectura única de la posición actual, encapsulada en una Promesa.
 * Internamente usa getCurrentPosition (API basada en callbacks) y la adapta
 * al estilo moderno .then() / .catch() sin usar async/await.
 *
 * @param {PositionOptions} [opcionesPersonalizadas] - Permite sobrescribir
 *   enableHighAccuracy, timeout y/o maximumAge según el caso de uso.
 * @returns {Promise<{latitud:number, longitud:number, precisionMetros:number, timestamp:number}>}
 */
function obtenerUbicacionActual(opcionesPersonalizadas) {
  // Mezclamos opciones por defecto con las que mande quien llama.
  // Object.assign copia las propiedades del segundo objeto sobre el primero.
  const opciones = Object.assign(
    {
      // true = intenta usar GPS (más preciso, más lento, más batería).
      // En escritorio sin GPS puede provocar TIMEOUT con más facilidad.
      enableHighAccuracy: true,
      // Máximo de milisegundos que esperamos antes de fallar con TIMEOUT.
      timeout: 8000,
      // Si hay una lectura reciente (≤ 30 s), el navegador puede reutilizarla.
      maximumAge: 30000 // Acepta una lectura reciente de hasta 30 segundos
    },
    // Lo que pase el consumidor pisa los valores por defecto.
    opcionesPersonalizadas
  );

  // Devolvemos una Promesa nueva: resolve = éxito, reject = fallo.
  return new Promise((resolve, reject) => {
    // Comprobamos que el navegador exponga la Geolocation API.
    if (!('geolocation' in navigator)) {
      // Si no existe, rechazamos de inmediato con un Error claro.
      reject(new Error('Este navegador no soporta la API de Geolocalización.'));
      // return evita seguir ejecutando getCurrentPosition.
      return;
    }

    // Llamada nativa: recibe callback de éxito, callback de error y opciones.
    navigator.geolocation.getCurrentPosition(
      // --- successCallback ---
      (posicion) => {
        // Convertimos GeolocationPosition a un objeto plano y fácil de usar.
        resolve({
          // Latitud en grados decimales (WGS84).
          latitud: posicion.coords.latitude,
          // Longitud en grados decimales (WGS84).
          longitud: posicion.coords.longitude,
          // Margen de error en metros (radio de confianza ~95%), redondeado.
          // Sirve para distinguir GPS fino (< 30 m) de Wi-Fi / IP.
          precisionMetros: Math.round(posicion.coords.accuracy),
          // Momento exacto (ms desde Epoch) en que se fijó la coordenada.
          timestamp: posicion.timestamp
        });
      },
      // --- errorCallback ---
      (error) => {
        // Traducimos el error nativo y lo rechazamos como Error estándar.
        const errorTraducido = new Error(traducirErrorGeolocalizacion(error));
        // Conservamos el código original (1 DENIED, 2 UNAVAILABLE, 3 TIMEOUT)
        // para que quien consuma la promesa pueda decidir qué Plan B mostrar.
        errorTraducido.codigo = error.code;
        reject(errorTraducido);
      },
      // Tercer argumento: PositionOptions (accuracy, timeout, maximumAge).
      opciones
    );
  });
}

/**
 * Consulta el estado actual del permiso de geolocalización SIN disparar
 * el diálogo nativo del sistema. Útil para decidir si mostrar la tarjeta
 * de Pre-Permiso, leer directo o activar el Plan B.
 *
 * @returns {Promise<'granted'|'denied'|'prompt'>}
 *   - granted: el usuario ya permitió → se puede leer sin pedir de nuevo.
 *   - denied:  el usuario bloqueó → no hay diálogo nativo, hay que usar Plan B.
 *   - prompt:  aún no decide → mostrar tarjeta explicativa y luego pedir.
 */
function consultarEstadoPermisoGeo() {
  // Algunos navegadores antiguos no implementan Permissions API.
  if (!('permissions' in navigator)) {
    // Asumimos 'prompt' para no romper el flujo de Pre-Permiso.
    return Promise.resolve('prompt');
  }

  // Pedimos el estado del permiso llamado "geolocation".
  return navigator.permissions
    .query({ name: 'geolocation' })
    // Extraemos solo la cadena de estado del PermissionStatus.
    .then((resultado) => resultado.state) // 'granted', 'denied' o 'prompt'
    // Si la consulta falla (p. ej. Safari en ciertos contextos), caemos a 'prompt'.
    .catch(() => 'prompt');
}
