// Lo que hace cualquier canal con un mensaje que llega: cargar los datos del negocio,
// recordar a la persona, pasarle el mensaje al cerebro y guardar lo que pasó.
// Lo usan igual el servidor de verdad (worker.js), el simulador y las pruebas.

import { procesar } from './cerebro.js';
import { armarDatos } from './planilla.js';
import { partesAR } from './texto.js';
import { costoUSD, estadoDelTope, mesDe } from './ia/index.js';

/** Lleva la cuenta del gasto de IA del mes contra el tope del cliente. */
export function crearGasto({ almacen, configIA = {}, ahora }) {
  const mes = mesDe(partesAR(ahora).iso);
  const tope = Number(configIA.tope_mensual_usd ?? 0);
  const sumar = async (d) => {
    const antes = estadoDelTope((await almacen.gastoMes(mes)).usd, tope);
    const g = await almacen.sumarGasto(mes, d);
    const despues = estadoDelTope(g.usd, tope);
    return { usd: g.usd, tope, cruzo: antes !== despues && despues !== 'ok' ? despues : null };
  };
  return {
    async estado() { return estadoDelTope((await almacen.gastoMes(mes)).usd, tope); },
    async ver() { return { ...(await almacen.gastoMes(mes)), tope, mes }; },
    sumar: (uso) => sumar({ usd: costoUSD(configIA, uso), entrada: uso.entrada ?? 0, salida: uso.salida ?? 0, llamadas: 1 }),
    sumarUSD: (usd) => sumar({ usd }),
  };
}

/**
 * Trae los datos del negocio. Si la planilla nueva tiene errores, sigue con la última buena
 * (el dueño puede romper una celda sin romper el asistente) y devuelve los errores para avisar.
 */
export async function cargarDatos({ config, almacen, leerHojas, ahora, forzar = false }) {
  const guardado = await almacen.cacheGet('datos');
  const cadaMin = config.planilla?.refrescar_min ?? 5;
  if (guardado && !forzar && ahora.getTime() - guardado.ts < cadaMin * 60000) return { datos: guardado.v.datos, origen: 'guardado' };
  let errores;
  try {
    const hojas = await leerHojas();
    const r = armarDatos(hojas, { anio: Number(partesAR(ahora).iso.slice(0, 4)) });
    if (!r.errores.length) {
      await almacen.cachePut('datos', { datos: r.datos, avisos: r.avisos }, ahora.getTime());
      return { datos: r.datos, avisos: r.avisos, origen: 'planilla' };
    }
    errores = r.errores;
  } catch (err) {
    errores = [`No pude leer la planilla: ${err?.message ?? err}`];
  }
  if (guardado) {
    await almacen.cachePut('datos', guardado.v, ahora.getTime()); // no reintentar en cada mensaje
    return { datos: guardado.v.datos, errores, origen: 'ultima_buena' };
  }
  return { datos: null, errores, origen: 'ninguno' };
}

/** Atiende un mensaje de punta a punta. Devuelve lo que hay que mandar y los avisos para el negocio. */
export async function atender({ config, datos, almacen, mensaje, ahora = new Date(), servicios = {} }) {
  if (mensaje.id && await almacen.yaVisto(`${mensaje.canal}:${mensaje.id}`, ahora.getTime())) return { respuestas: [], eventos: [], repetido: true };
  const clave = `${mensaje.canal}:${mensaje.de}`;
  const estado = await almacen.getEstado(clave);
  const gasto = servicios.gasto ?? crearGasto({ almacen, configIA: config.ia, ahora });
  const r = await procesar({ config, datos, estado, mensaje, ahora, servicios: { ...servicios, gasto } });
  if (r.borrar) await almacen.borrarContacto(clave);
  else {
    await almacen.setEstado(clave, r.estado);
    if (config.registro?.activo !== false) {
      await almacen.registrar({ ts: ahora.getTime(), canal: mensaje.canal, contacto: mensaje.de, entrada: r.registro.entrada, salida: r.registro.salida, intencion: r.registro.intencion, via: r.registro.via, extra: { nivel: r.registro.nivel, uso: r.registro.uso, error: r.registro.error ?? r.registro.error_ia, sin_ia: r.registro.sin_ia } });
    }
  }
  return r;
}
