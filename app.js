// =============================================================================
// app.js
// Orquesta la UX de la PWA: Pre-Permiso, lectura GPS, Plan B manual,
// diagnóstico de precisión y ejemplos de reutilización de geo-helper.js.
// Todo con .then() / .catch() (sin async/await) y disparado por clics
// (requisito de iOS / Safari / WebKit).
// =============================================================================

// --- Registro del Service Worker (habilita caché offline / PWA) ---

// Comprobamos si el navegador soporta Service Workers.
if ('serviceWorker' in navigator) {
  // Registramos el archivo sw.js relativo a esta página.
  navigator.serviceWorker
    .register('./sw.js')
    // Si el registro funciona, lo dejamos asentado en consola.
    .then(function () {
      console.log('[SW] Service Worker registrado');
    })
    // Si falla (HTTP inseguro, ruta mala, etc.), avisamos sin romper la app.
    .catch(function (error) {
      console.warn('[SW] No se pudo registrar:', error);
    });
}

// Variable global para recordar la última ubicación exitosa (si se necesita después).
var ubicacionActual = null;

/**
 * Atajo para document.getElementById.
 * Evita repetir esa llamada en todo el archivo.
 * @param {string} id - Identificador del elemento en el HTML.
 * @returns {HTMLElement|null}
 */
function $(id) {
  // Busca en el DOM el elemento cuyo id coincide con el parámetro.
  return document.getElementById(id);
}

/**
 * Muestra un elemento quitando el atributo HTML hidden.
 * @param {HTMLElement|null} elemento
 */
function mostrar(elemento) {
  // Solo actuamos si el nodo existe (evita errores si el id no está).
  if (elemento) {
    // hidden = false → el navegador vuelve a renderizar el bloque.
    elemento.hidden = false;
  }
}

/**
 * Oculta un elemento con el atributo HTML hidden.
 * @param {HTMLElement|null} elemento
 */
function ocultar(elemento) {
  // Misma guarda: no hacemos nada si el elemento es null/undefined.
  if (elemento) {
    // hidden = true → el bloque desaparece de la interfaz.
    elemento.hidden = true;
  }
}

/**
 * Enciende el indicador de carga y limpia errores previos.
 * @param {string} [texto] - Mensaje opcional; si no hay, usa uno por defecto.
 */
function mostrarCargando(texto) {
  // Referencia al párrafo de estado de carga.
  var nodo = $('estado-carga');
  // Escribimos el texto recibido o el mensaje por defecto.
  nodo.textContent = texto || 'Obteniendo coordenadas...';
  // Hacemos visible el indicador.
  mostrar(nodo);
  // Ocultamos cualquier error anterior para no confundir al usuario.
  ocultar($('mensaje-error'));
}

/**
 * Apaga el indicador de carga.
 */
function ocultarCargando() {
  // Simplemente oculta el nodo de carga.
  ocultar($('estado-carga'));
}

/**
 * Muestra un mensaje de error visible y accesible (role="alert" en HTML).
 * @param {string} mensaje - Texto del fallo (TIMEOUT, denegado, etc.).
 */
function mostrarMensajeError(mensaje) {
  // Primero apagamos la animación/texto de "cargando".
  ocultarCargando();
  // Referencia al párrafo de error.
  var nodo = $('mensaje-error');
  // Colocamos el mensaje recibido.
  nodo.textContent = mensaje;
  // Lo hacemos visible en pantalla.
  mostrar(nodo);
}

/**
 * Activa el Plan B: selector manual de zona.
 * @param {boolean} mostrarAyudaDenegado - Si es true, también muestra cómo
 *   reactivar el permiso en el navegador (caso estado === 'denied').
 */
function habilitarSelectorManualZona(mostrarAyudaDenegado) {
  // Contenedor del selector manual.
  var selector = $('selector-manual');
  // Lo hacemos visible.
  mostrar(selector);
  // Si el permiso está bloqueado, explicamos cómo desbloquearlo.
  if (mostrarAyudaDenegado) {
    mostrar($('ayuda-permiso-denegado'));
  } else {
    // En TIMEOUT u otros errores no hace falta la ayuda de "permiso denegado".
    ocultar($('ayuda-permiso-denegado'));
  }
}

/**
 * Clasifica la calidad de la señal según coords.accuracy (metros).
 * @param {number} metros - Margen de error redondeado.
 * @returns {{etiqueta:string, clase:string}} Texto y clase CSS a aplicar.
 */
function clasificarPrecision(metros) {
  // Menos de 30 metros suele indicar GPS satelital de buena calidad.
  if (metros < 30) {
    return {
      etiqueta: 'Precisión GPS Alta',
      // Clase CSS que pinta la etiqueta en verde.
      clase: 'alta'
    };
  }
  // 30 m o más: típico de triangulación Wi-Fi o estimación por IP.
  return {
    etiqueta: 'Ubicación Aproximada (Wi-Fi / IP)',
    // Clase CSS que pinta la etiqueta en tono ámbar.
    clase: 'aproximada'
  };
}

/**
 * Pinta en pantalla latitud, longitud, precisión, hora y etiqueta de calidad.
 * @param {{latitud:number, longitud:number, precisionMetros:number, timestamp:number}} ubicacion
 */
function renderizarResultadoUbicacion(ubicacion) {
  // Ya tenemos datos: apagamos "cargando".
  ocultarCargando();
  // Limpiamos errores previos.
  ocultar($('mensaje-error'));
  // Cerramos la tarjeta de Pre-Permiso si seguía abierta.
  ocultar($('tarjeta-prepermiso'));

  // Guardamos la ubicación por si otra parte de la app la necesita.
  ubicacionActual = ubicacion;

  // Mostramos latitud con 6 decimales (~0.1 m de resolución tipográfica).
  $('dato-latitud').textContent = ubicacion.latitud.toFixed(6);
  // Igual para longitud.
  $('dato-longitud').textContent = ubicacion.longitud.toFixed(6);
  // Precisión en metros, con unidad.
  $('dato-precision').textContent = ubicacion.precisionMetros + ' m';
  // Convertimos el timestamp a fecha/hora local legible.
  $('dato-timestamp').textContent = new Date(ubicacion.timestamp).toLocaleString();

  // Calculamos si es GPS alta o ubicación aproximada.
  var calidad = clasificarPrecision(ubicacion.precisionMetros);
  // Nodo de la etiqueta visual.
  var etiqueta = $('etiqueta-precision');
  // Texto de la etiqueta ("Precisión GPS Alta" o "Ubicación Aproximada...").
  etiqueta.textContent = calidad.etiqueta;
  // Clases base + clase de color (alta / aproximada).
  etiqueta.className = 'etiqueta-precision ' + calidad.clase;

  // Finalmente mostramos el bloque de resultados.
  mostrar($('resultado-ubicacion'));
}

/**
 * Dispara la lectura real de GPS/Wi-Fi usando el helper.
 * Debe invocarse desde un clic del usuario (gesto) para no fallar en iOS.
 * @param {PositionOptions} [opciones]
 * @returns {Promise}
 */
function solicitarLecturaReal(opciones) {
  // Feedback inmediato: "estamos trabajando".
  mostrarCargando('Obteniendo coordenadas...');
  // Ocultamos la tarjeta de consentimiento; el diálogo nativo vendrá ahora.
  ocultar($('tarjeta-prepermiso'));

  // Llamamos al módulo reutilizable (geo-helper.js).
  return obtenerUbicacionActual(opciones)
    // Si hubo TIMEOUT con alta precisión (típico en laptops sin chip GPS),
    // reintentamos UNA vez con baja precisión (Wi-Fi / IP) antes del Plan B.
    .catch(function (error) {
      var usoAltaPrecision = !opciones || opciones.enableHighAccuracy !== false;
      if (error.codigo === 3 && usoAltaPrecision) {
        console.warn('[Geo] TIMEOUT con GPS; reintentando con baja precisión...');
        mostrarCargando('Sin GPS a tiempo, probando ubicación por Wi-Fi / IP...');
        return obtenerUbicacionActual({ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
      }
      // Cualquier otro error se propaga al siguiente .catch().
      throw error;
    })
    // Rama de éxito: pintar coordenadas e indicador de precisión.
    .then(function (ubicacion) {
      renderizarResultadoUbicacion(ubicacion);
      // Devolvemos la ubicación por si quien llamó quiere encadenar más lógica.
      return ubicacion;
    })
    // Rama de fallo: mensaje + Plan B (selector manual).
    .catch(function (error) {
      console.warn('[Geo] Fallback activado:', error.message);
      mostrarMensajeError(error.message);
      // Si el usuario denegó en el diálogo nativo (código 1), mostramos cómo reactivarlo.
      habilitarSelectorManualZona(error.codigo === 1);
    });
}

/**
 * Flujo principal de Pre-Permiso UX.
 * 1) Consulta el estado del permiso sin abrir el diálogo nativo.
 * 2) Según el estado:
 *    - granted → lee directo
 *    - prompt  → muestra tarjeta explicativa
 *    - denied  → Plan B + instrucciones para reactivar
 */
function iniciarFlujoUbicacion() {
  // Limpiamos la UI de ejecuciones anteriores.
  ocultar($('mensaje-error'));
  ocultar($('resultado-ubicacion'));
  ocultar($('tarjeta-prepermiso'));
  ocultar($('selector-manual'));

  // Preguntamos a Permissions API el estado actual.
  consultarEstadoPermisoGeo()
    .then(function (estado) {
      // Log de diagnóstico para la consola del laboratorio.
      console.log('[Geo] Estado del permiso:', estado);

      // Ya había consentimiento → no molestamos con otra tarjeta.
      if (estado === 'granted') {
        return solicitarLecturaReal({ enableHighAccuracy: true, timeout: 7000 });
      }

      // El usuario bloqueó antes → el diálogo nativo NO volverá a salir.
      if (estado === 'denied') {
        mostrarMensajeError(
          'El permiso de ubicación está denegado. Usa el selector manual o reactívalo en el navegador.'
        );
        // true = sí mostrar ayuda de cómo reactivar el permiso.
        habilitarSelectorManualZona(true);
        // Terminamos este then sin devolver promesa adicional.
        return;
      }

      // estado === 'prompt' (o desconocido): aún no decidió.
      // Mostramos la tarjeta propia ANTES del diálogo nativo del sistema.
      mostrar($('tarjeta-prepermiso'));
    })
    // Si falló hasta la consulta del permiso, activamos Plan B genérico.
    .catch(function (error) {
      mostrarMensajeError(error.message || 'No se pudo consultar el estado del permiso.');
      habilitarSelectorManualZona(error.codigo === 1);
    });
}

/**
 * Ejemplo de reutilización 1:
 * Adjunta coordenadas a un "reporte técnico" y deja el paquete listo
 * (p. ej. para enviarlo o encolarlo en IndexedDB).
 * @param {Object} datosFormulario - Datos del reporte sin coordenadas.
 * @returns {Promise}
 */
function enviarReporteConUbicacion(datosFormulario) {
  // Indicamos que estamos buscando GPS de alta precisión.
  mostrarCargando('Obteniendo coordenadas...');

  // Pedimos lectura con alta precisión y timeout de 7 s.
  return obtenerUbicacionActual({ enableHighAccuracy: true, timeout: 7000 })
    .then(function (ubicacion) {
      // Fusionamos el formulario original con las coordenadas obtenidas.
      var paqueteCompleto = Object.assign({}, datosFormulario, {
        coordenadas: ubicacion
      });
      // En una PWA real aquí se enviaría a red o se guardaría offline.
      console.log('Paquete listo para enviar o encolar en IndexedDB:', paqueteCompleto);
      // Mostramos el resultado en pantalla.
      renderizarResultadoUbicacion(ubicacion);
      // Devolvemos el paquete a quien encadene esta promesa.
      return paqueteCompleto;
    })
    .catch(function (error) {
      // Si falla (denegado / TIMEOUT / sin señal), Plan B sin bloquear al usuario.
      console.warn('[Geo] Fallback activado:', error.message);
      mostrarMensajeError(error.message);
      habilitarSelectorManualZona(error.codigo === 1);
    });
}

/**
 * Ejemplo de reutilización 2:
 * Lectura rápida y de baja precisión (ideal escritorio / filtrar sucursales).
 * enableHighAccuracy: false reduce TIMEOUT en equipos sin chip GPS.
 * @returns {Promise}
 */
function buscarSucursalesCercanas() {
  // Mensaje de carga específico de este flujo.
  mostrarCargando('Buscando sucursales cercanas...');

  // Baja precisión + aceptar caché de hasta 60 s = respuesta más rápida.
  return obtenerUbicacionActual({ enableHighAccuracy: false, maximumAge: 60000 })
    .then(function (ubicacion) {
      // Aquí filtrarías sucursales por distancia; por ahora solo lo registramos.
      console.log(
        'Filtrando sucursales cerca de ' + ubicacion.latitud + ', ' + ubicacion.longitud
      );
      // Reutilizamos el mismo renderizado de resultados.
      renderizarResultadoUbicacion(ubicacion);
      return ubicacion;
    })
    .catch(function (error) {
      console.warn('[Geo] Fallback activado:', error.message);
      mostrarMensajeError(error.message);
      habilitarSelectorManualZona(error.codigo === 1);
    });
}

/**
 * Guarda la zona elegida en el selector manual (Plan B).
 * No usa GPS: funciona aunque el permiso esté denegado o haya TIMEOUT.
 */
function guardarZonaManual() {
  // Referencia al <select> de zonas.
  var select = $('zona-manual');
  // Valor técnico de la opción (ej. "utez").
  var valor = select.value;
  // Texto visible de la opción seleccionada (ej. "Campus UTEZ").
  var texto = select.options[select.selectedIndex]
    ? select.options[select.selectedIndex].text
    : '';

  // Si eligió el placeholder vacío, pedimos una zona real.
  if (!valor) {
    mostrarMensajeError('Selecciona una zona antes de continuar.');
    return;
  }

  // Limpiamos errores y confirmamos la elección.
  ocultar($('mensaje-error'));
  var confirmacion = $('zona-confirmada');
  confirmacion.textContent = 'Zona registrada: ' + texto;
  mostrar(confirmacion);

  // Log para depuración / laboratorio.
  console.log('[Geo] Zona manual seleccionada:', { zona: valor, etiqueta: texto });
}

// =============================================================================
// Eventos de UI
// IMPORTANTE: en iOS/Safari la geolocalización debe nacer de un gesto del
// usuario (clic/tap). Por eso TODAS las lecturas se enganchan a addEventListener('click').
// =============================================================================

// Botón principal: arranca el flujo de Pre-Permiso.
$('btn-adjuntar').addEventListener('click', function () {
  iniciarFlujoUbicacion();
});

// Confirmación dentro de la tarjeta: aquí sí se llama a getCurrentPosition.
$('btn-confirmar-geo').addEventListener('click', function () {
  // Debe ejecutarse en el mismo gesto de usuario (clic) para iOS Safari.
  solicitarLecturaReal({ enableHighAccuracy: true, timeout: 8000 });
});

// El usuario rechaza compartir GPS → Plan B inmediato.
$('btn-cancelar-prepermiso').addEventListener('click', function () {
  ocultar($('tarjeta-prepermiso'));
  habilitarSelectorManualZona(false);
});

// Guarda la zona elegida en el selector manual.
$('btn-guardar-zona').addEventListener('click', function () {
  guardarZonaManual();
});

// Demo: reutiliza el helper para un "reporte técnico" con alta precisión.
$('btn-reporte').addEventListener('click', function () {
  enviarReporteConUbicacion({
    tipo: 'reporte-tecnico',
    descripcion: 'Falla reportada desde la PWA',
    // Marca de tiempo de creación del reporte.
    creadoEn: Date.now()
  });
});

// Demo: reutiliza el helper con baja precisión (menos TIMEOUT en laptops).
$('btn-sucursales').addEventListener('click', function () {
  buscarSucursalesCercanas();
});
