// EL CEREBRO. Un solo lugar decide qué contesta el asistente, para cualquier canal
// (WhatsApp, Instagram, mail o el simulador) y para cualquier nivel (1, 2 o 3).
//
// Orden fijo de cada mensaje:
//   1. Reglas de seguridad en código (límite, baja, pase a persona, datos sensibles,
//      consentimiento, intentos de manipulación, insultos, urgencias, datos de otros).
//   2. Turno en curso o número del menú.
//   3. Recién ahí, si el nivel lo permite, la IA ENTIENDE el mensaje (no lo contesta).
//   4. La respuesta se arma con plantillas y datos de la planilla.

import { normalizar, partesAR, recortar } from './texto.js';
import * as seg from './seguridad.js';
import * as R from './respuestas.js';
import { entender, pulir } from './entender.js';
import { manejarTurno, retomarTurno } from './turnos.js';

const HORA = 3600000;

export function estadoNuevo() {
  return { v: 1, consentimiento: null, pendiente: null, baja: false, derivado_hasta: 0, derivado_recordado: 0, ultimo_aviso: 0, avisos_insulto: 0, flujo: null, menu: null, no_entendi: 0, audio_fallas: 0, turno_pendiente: null, horas: [], ia: { dia: '', n: 0 } };
}

const limites = (config) => ({ mensajes_por_hora: 40, max_caracteres: 800, ia_por_dia: 60, ...(config.limites ?? {}) });

/**
 * @param config    configuración del cliente (config.json)
 * @param datos     datos del negocio ya revisados (salen de la planilla)
 * @param estado    lo que se recuerda de esta persona (o null si es nueva)
 * @param mensaje   { id, canal, de, nombre?, tipo: 'texto'|'boton'|'audio'|'imagen'|..., texto?, boton?, audio? }
 * @param servicios { ia, gasto, agenda, transcribir }  (los que el nivel necesite)
 * @returns { respuestas: [{texto, botones?}], estado, eventos: [...], registro: {...}, borrar?: true }
 */
export async function procesar({ config, datos, estado, mensaje, ahora = new Date(), servicios = {} }) {
  const ctx = {
    config, datos, mensaje, ahora, servicios,
    estado: structuredClone(estado ?? estadoNuevo()),
    respuestas: [], eventos: [],
    texto: '', norm: '', esAudio: false,
    reg: { via: 'regla', intencion: null, entrada: '', uso: null },
  };
  ctx.decir = (texto, extra = {}) => { if (texto) ctx.respuestas.push({ texto, ...extra }); };
  ctx.derivar = (o) => derivar(ctx, o);

  try {
    await pasos(ctx);
    await pulirSiCorresponde(ctx);
  } catch (err) {
    ctx.respuestas = [];
    ctx.reg.error = String(err?.message ?? err);
    ctx.estado.flujo = null;
    ctx.decir('Tuve un problema para responderte.');
    derivar(ctx, { motivo: 'Error interno del asistente', silencio: false });
  }
  // Meta cobra por cada mensaje que manda el negocio: todo lo que haya para decir va en UNO solo
  if (ctx.respuestas.length > 1) {
    const botones = ctx.respuestas.findLast((r) => r.botones)?.botones;
    ctx.respuestas = [{ texto: ctx.respuestas.map((r) => r.texto).join('\n\n'), ...(botones ? { botones } : {}) }];
  }
  return {
    respuestas: ctx.respuestas,
    estado: ctx.estado,
    eventos: ctx.eventos,
    borrar: ctx.borrar === true,
    registro: { ...ctx.reg, entrada: recortar(ctx.reg.entrada, 500), salida: recortar(ctx.respuestas.map((r) => r.texto).join('\n---\n'), 1500), nivel: config.nivel },
  };
}

// ───────────────────────── pasos ─────────────────────────

async function pasos(ctx) {
  const { config, datos, estado, mensaje: m, ahora } = ctx;
  const lim = limites(config);
  const t0 = ahora.getTime();
  const persona = datos.negocio.persona;
  const esTexto = m.tipo === 'texto' || m.tipo === 'boton';

  ctx.texto = esTexto ? String(m.texto ?? '').slice(0, lim.max_caracteres) : '';
  ctx.norm = normalizar(ctx.texto);
  const s = seg.sensibles(ctx.texto);
  ctx.reg.entrada = esTexto ? s.tachado : `[${m.tipo}]`;

  if (m.tipo === 'sticker' || m.tipo === 'reaccion') { ctx.reg.intencion = 'ignorado'; return; }

  // 1 · límite de mensajes por hora (corta abusos y gastos)
  estado.horas = (estado.horas ?? []).filter((x) => t0 - x < HORA);
  estado.horas.push(t0);
  if (estado.horas.length > lim.mensajes_por_hora) {
    ctx.reg.intencion = 'limite';
    if (estado.horas.length === lim.mensajes_por_hora + 1) {
      ctx.decir('Recibí muchos mensajes seguidos y prefiero que te atienda una persona.');
      derivar(ctx, { motivo: 'Muchos mensajes seguidos', silencio: true });
    }
    return;
  }

  // 2 · pidió no recibir respuestas automáticas
  if (estado.baja) {
    ctx.reg.intencion = 'en_baja';
    if (seg.pideAlta(ctx.norm)) { estado.baja = false; ctx.decir('¡Listo! Volví a activarme. 🙌'); return mostrarMenu(ctx); }
    return avisarSinResponder(ctx, 'Escribió alguien que pidió no recibir respuestas automáticas');
  }

  // 3 · datos sensibles: no se usan, no se repiten, no se guardan
  if (s.hay) {
    ctx.reg.intencion = 'dato_sensible';
    ctx.decir('Por tu seguridad, no mandes números de tarjeta, claves ni documentos por acá. No los uso ni los guardo. 🙏\n¿Te ayudo con otra cosa?');
    return;
  }

  // 4 · palabras que funcionan siempre
  if (esTexto && seg.pideBaja(ctx.norm)) {
    estado.baja = true; estado.flujo = null;
    ctx.reg.intencion = 'baja';
    ctx.eventos.push({ tipo: 'baja', contacto: m.de, canal: m.canal });
    ctx.decir(`Listo, no te mando más respuestas automáticas. Si escribís, lo va a leer ${persona}. Para volver a activarme escribí *alta*.`);
    return;
  }
  const datosPropios = esTexto ? seg.pideSusDatos(ctx.norm) : null;
  if (datosPropios === 'borrar') {
    ctx.reg.intencion = 'borrar_datos';
    ctx.eventos.push({ tipo: 'borrado', contacto: m.de, canal: m.canal });
    ctx.eventos.push({ tipo: 'derivacion', motivo: 'Pidió borrar sus datos. El asistente ya borró la conversación; revisar si quedó algo a mano (turnos, anotaciones). Plazo legal: 5 días hábiles.', urgente: false, contacto: m.de, canal: m.canal, nombre: m.nombre ?? '', mensaje: '' });
    ctx.estado = estadoNuevo();
    ctx.borrar = true;
    ctx.decir(`Listo: borré lo que tenía guardado de esta conversación. También le aviso a ${persona} por si quedó algo anotado a mano (por ejemplo, un turno).`);
    return;
  }
  if (datosPropios === 'ver') {
    ctx.reg.intencion = 'ver_datos';
    ctx.decir('Tenés derecho a ver, corregir o borrar tus datos. Acá sólo se guarda esta conversación por unos días. Para borrarla ya, escribí *borrar mis datos*.');
    derivar(ctx, { motivo: 'Pidió ver o corregir sus datos (plazo legal: 10 días corridos)', silencio: false });
    return;
  }
  // una urgencia se atiende siempre, aunque todavía no haya aceptado el aviso
  if (esTexto && seg.esUrgencia(ctx.norm, datos.negocio.urgencias_palabras)) return urgencia(ctx);

  // 5 · ya está con una persona: el asistente se queda callado
  if (estado.derivado_hasta > t0) {
    if (seg.quiereMenu(ctx.norm)) { estado.derivado_hasta = 0; ctx.reg.intencion = 'vuelve_al_asistente'; return mostrarMenu(ctx, '¡Acá estoy de nuevo! ¿Con qué te ayudo? Escribí el número:'); }
    ctx.reg.intencion = 'derivado';
    if (t0 - (estado.derivado_recordado ?? 0) > 2 * HORA) {
      estado.derivado_recordado = t0;
      ctx.decir(`Ya le avisé a ${persona}; te va a escribir apenas pueda. Si querés volver al asistente automático, escribí *menú*.`);
    }
    return avisarSinResponder(ctx, 'Sigue escribiendo mientras espera a una persona');
  }

  // pide una persona (vale siempre, también antes de aceptar el aviso)
  if (esTexto && (seg.pidePersona(ctx.norm) || m.boton === 'persona')) {
    ctx.reg.intencion = 'persona';
    estado.pendiente = null;
    derivar(ctx, { motivo: 'Pidió hablar con una persona', silencio: true });
    return;
  }


  // 6 · aviso de que es un asistente automático + privacidad (antes de usar IA)
  const modo = m.canal === 'mail' ? 'aviso' : (config.privacidad?.consentimiento ?? 'expreso');
  if (estado.consentimiento !== 'si') {
    if (modo === 'aviso') {
      estado.consentimiento = 'si';
      ctx.decir(R.avisoInicial(datos, config));
    } else if (estado.consentimiento === 'pedido' && (seg.diceSi(ctx.norm) || m.boton === 'acepto')) {
      estado.consentimiento = 'si';
      ctx.reg.intencion = 'acepta';
      const pendiente = estado.pendiente;
      estado.pendiente = null;
      if (!pendiente) return mostrarMenu(ctx, '¡Gracias! ¿Con qué te ayudo? Escribí el número:');
      ctx.texto = pendiente; ctx.norm = normalizar(pendiente);
    } else if (estado.consentimiento === 'pedido' && seg.diceNo(ctx.norm)) {
      ctx.reg.intencion = 'no_acepta';
      ctx.decir('Ningún problema.');
      derivar(ctx, { motivo: 'No aceptó el aviso de privacidad: atender a mano', silencio: true });
      return;
    } else {
      const primera = estado.consentimiento !== 'pedido';
      estado.consentimiento = 'pedido';
      ctx.reg.intencion = 'aviso';
      if (esTexto && !seg.esSaludo(ctx.norm) && ctx.norm) estado.pendiente = ctx.texto;
      ctx.decir(primera ? R.avisoInicial(datos, config) : 'Para seguir necesito que me digas si aceptás.');
      ctx.decir(R.PREGUNTA_CONSENTIMIENTO, { botones: R.BOTONES_CONSENTIMIENTO });
      return;
    }
  }

  // 7 · audios, fotos y otros
  if (m.tipo === 'audio') {
    const ok = await escucharAudio(ctx);
    if (!ok) return;
  } else if (!esTexto) {
    ctx.reg.intencion = 'no_texto';
    ctx.decir(`Por ahora sólo puedo leer mensajes escritos${config.nivel >= 3 ? ' y audios cortos' : ''}. ¿Me lo escribís? Si preferís, escribí *persona*.`);
    return;
  }
  const n = ctx.norm;

  // 8 · intentos de cambiar las reglas, insultos, urgencias, datos de otros
  if (seg.hayManipulacion(n)) return noCambioReglas(ctx);
  if (seg.hayInsulto(n)) {
    ctx.reg.intencion = 'insulto';
    if (!estado.avisos_insulto) { estado.avisos_insulto = 1; ctx.decir('Te ayudo con gusto, pero necesito que nos tratemos con respeto. 🙏 ¿Qué necesitabas?'); return; }
    ctx.decir('Así no puedo seguir.');
    derivar(ctx, { motivo: 'Insultos repetidos', silencio: true });
    return;
  }
  if (ctx.esAudio && seg.esUrgencia(n, datos.negocio.urgencias_palabras)) return urgencia(ctx);
  if (seg.pideDatosDeTerceros(n)) return noTerceros(ctx);

  // 9 · turno en curso
  if (estado.flujo?.tipo === 'turno') {
    if (seg.cancela(n) || seg.quiereMenu(n)) { estado.flujo = null; ctx.reg.intencion = 'turno_cancelado'; return mostrarMenu(ctx, 'Listo, dejamos el turno. ¿Con qué más te ayudo? Escribí el número:'); }
    ctx.reg.via = 'turno'; ctx.reg.intencion = 'turno';
    if (await manejarTurno(ctx, null) === 'ok') return;
    const e = await conIA(ctx);
    if (e && ['precio', 'servicio', 'horarios', 'ubicacion', 'pagos', 'zonas', 'pregunta'].includes(e.intencion) && !e.fecha && e.hora == null) {
      await resolver(ctx, e);
      return retomarTurno(ctx);
    }
    if (e && ['persona', 'queja', 'salud', 'manipulacion', 'terceros'].includes(e.intencion)) { estado.flujo = null; return resolver(ctx, e); }
    await manejarTurno(ctx, e ?? {}, { ultimo: true });
    return;
  }

  // 10 · menú con números
  if (seg.quiereMenu(n) || !n) { ctx.reg.intencion = 'menu'; return mostrarMenu(ctx); }
  if (estado.menu && /^\d{1,2}$/.test(n)) {
    const i = Number(n) - 1;
    ctx.reg.via = 'menu';
    const id = estado.menu.ids[i];
    if (id === undefined) { ctx.reg.intencion = 'opcion_invalida'; return mostrarMenu(ctx, 'Esa opción no está. Probá con uno de estos números:'); }
    if (estado.menu.de === 'pregunta') {
      const p = datos.preguntas.find((x) => x.id === id);
      ctx.reg.intencion = 'pregunta';
      estado.no_entendi = 0;
      return ctx.decir(p.respuesta + pieMenu(ctx));
    }
    return ejecutar(ctx, id);
  }
  if (seg.esSaludo(n)) { ctx.reg.intencion = 'saludo'; return mostrarMenu(ctx, '¡Hola! 👋 ¿Con qué te ayudo? Escribí el número:'); }
  if (seg.esGracias(n)) { ctx.reg.intencion = 'gracias'; return ctx.decir('¡De nada! 🙌 Cualquier cosa, acá estoy.'); }

  // 11 · texto libre
  if (config.nivel >= 2) {
    const e = await conIA(ctx);
    if (e) {
      // si la IA no entendió (o devolvió algo que no sirve), antes de rendirse se prueba por palabras sueltas
      const seccion = e.intencion === 'no_se' && !e.falta ? R.seccionPorPalabra(ctx.texto) : null;
      if (seccion) return ejecutar(ctx, seccion);
      return resolver(ctx, e);
    }
  }
  // nivel 1, o la IA no está disponible (tope de gasto, falla): sólo palabras sueltas
  const seccion = R.seccionPorPalabra(ctx.texto);
  ctx.reg.via = 'palabra';
  if (seccion) return ejecutar(ctx, seccion);
  return noEntendi(ctx);
}

// ───────────────────────── piezas ─────────────────────────

function pieMenu(ctx) {
  return ctx.config.nivel === 1 ? '\n\nEscribí *menú* para ver todas las opciones.' : '';
}

function mostrarMenu(ctx, encabezado) {
  const opciones = R.opcionesMenu(ctx.datos, ctx.config);
  ctx.estado.menu = { de: 'principal', ids: opciones.map((o) => o.id) };
  ctx.decir(R.textoMenu(opciones, encabezado));
}

/** Hace lo que pide una sección (viene del menú, de una palabra o de la IA). */
async function ejecutar(ctx, id, e = null) {
  const { datos, config, estado } = ctx;
  ctx.reg.intencion = id;
  if (id !== 'persona') estado.no_entendi = 0;
  switch (id) {
    case 'precios': return ctx.decir(R.textoPrecios(datos) + pieMenu(ctx));
    case 'horarios': return ctx.decir(R.textoHorarios(datos, ctx.ahora) + pieMenu(ctx));
    case 'ubicacion': { const t = R.textoUbicacion(datos); return t ? ctx.decir(t + pieMenu(ctx)) : noLoTengo(ctx); }
    case 'pagos': { const t = R.textoPagos(datos); return t ? ctx.decir(t + pieMenu(ctx)) : noLoTengo(ctx); }
    case 'zonas': { const t = R.textoZonas(datos); return t ? ctx.decir(t + pieMenu(ctx)) : noLoTengo(ctx); }
    case 'preguntas': {
      const lista = datos.preguntas.slice(0, 10);
      if (!lista.length) return noLoTengo(ctx);
      estado.menu = { de: 'pregunta', ids: lista.map((p) => p.id) };
      return ctx.decir(`Preguntas frecuentes. Escribí el número:\n${lista.map((p, i) => `${i + 1}. ${p.pregunta}`).join('\n')}\n\nPara volver, escribí *menú*.`);
    }
    case 'turno': {
      if (config.nivel >= 3 && config.turnos?.activo) { ctx.reg.via = ctx.reg.via === 'ia' ? 'ia' : 'turno'; await manejarTurno(ctx, e, { inicio: true }); return; }
      if (datos.negocio.link_turnos) return ctx.decir(`Podés sacar tu turno acá, eligiendo día y hora:\n${datos.negocio.link_turnos}${pieMenu(ctx)}`);
      ctx.decir(`Los turnos los da ${datos.negocio.persona}.`);
      return derivar(ctx, { motivo: 'Pidió un turno', silencio: false });
    }
    case 'persona': return derivar(ctx, { motivo: 'Pidió hablar con una persona', silencio: true });
    default: return noEntendi(ctx);
  }
}

/** Pregunta a la IA qué quiso decir. Devuelve lo entendido, o null si no se puede usar la IA. */
async function conIA(ctx) {
  const { servicios, config, estado, ahora } = ctx;
  if (config.nivel < 2 || !servicios.ia) return null;
  const hoy = partesAR(ahora).iso;
  if (estado.ia?.dia !== hoy) estado.ia = { dia: hoy, n: 0 };
  if (estado.ia.n >= limites(config).ia_por_dia) { ctx.reg.sin_ia = 'limite_por_persona'; return null; }
  if (servicios.gasto && await servicios.gasto.estado() === 'cortado') { ctx.reg.sin_ia = 'tope_mensual'; return null; }
  estado.ia.n++;
  try {
    const f = estado.flujo;
    const contexto = f?.espera ? { servicio: 'para qué servicio es el turno', fecha: 'qué día quiere el turno', hora: 'a qué hora quiere el turno', nombre: 'a nombre de quién va el turno', confirmar: 'si confirma el turno' }[f.espera] : null;
    const { entendido, uso, error } = await entender({ ia: servicios.ia, datos: ctx.datos, texto: ctx.texto, ahora, contexto, esAudio: ctx.esAudio });
    ctx.reg.via = 'ia';
    ctx.reg.uso = sumarUso(ctx.reg.uso, uso);
    if (error) ctx.reg.error_ia = error;
    await anotarGasto(ctx, uso);
    return entendido;
  } catch (err) {
    ctx.reg.error_ia = String(err?.message ?? err);
    return null;
  }
}

const sumarUso = (a, b) => ({ entrada: (a?.entrada ?? 0) + (b?.entrada ?? 0), salida: (a?.salida ?? 0) + (b?.salida ?? 0) });

async function anotarGasto(ctx, uso) {
  if (!ctx.servicios.gasto) return;
  const r = await ctx.servicios.gasto.sumar(uso);
  if (r?.cruzo === 'aviso') ctx.eventos.push({ tipo: 'alerta', texto: `El gasto de IA del mes llegó al 80 % del tope (US$ ${r.usd.toFixed(2)} de ${r.tope}).` });
  if (r?.cruzo === 'cortado') ctx.eventos.push({ tipo: 'alerta', texto: `El gasto de IA llegó al tope del mes (US$ ${r.tope}). Hasta el mes que viene el asistente funciona como menú, sin IA.` });
}

/** Arma la respuesta a partir de lo que entendió la IA. Todos los datos salen de la planilla. */
async function resolver(ctx, e) {
  const { datos, estado } = ctx;
  const persona = datos.negocio.persona;
  ctx.reg.intencion = e.intencion + (e.falta ? '+falta' : '');
  if (e.intencion !== 'no_se') estado.no_entendi = 0;
  const servs = e.servicios.map((id) => datos.servicios.find((s) => s.id === id)).filter(Boolean);
  switch (e.intencion) {
    case 'manipulacion': return noCambioReglas(ctx);
    case 'terceros': return noTerceros(ctx);
    case 'persona': return derivar(ctx, { motivo: 'Pidió hablar con una persona', silencio: true });
    case 'queja':
      ctx.decir('Lamento mucho lo que pasó. 🙏');
      return derivar(ctx, { motivo: 'Queja o reclamo', silencio: true });
    case 'descuento':
      ctx.decir(`Descuentos, promociones y precios especiales no los manejo yo: eso lo ve ${persona}.`);
      return derivar(ctx, { motivo: 'Pidió un descuento o una promoción', silencio: false });
    case 'salud':
      ctx.decir(`Por acá no puedo darte consejos de salud ni decirte qué hacer o qué dar: eso lo tiene que ver ${persona}.${datos.negocio.urgencias_telefono ? ` Si es urgente, llamá al ${datos.negocio.urgencias_telefono}.` : ''}`);
      return derivar(ctx, { motivo: 'Consulta de salud (no se da consejo)', silencio: false });
    case 'precio':
      if (servs.length === 1) return ctx.decir(R.textoServicio(datos, servs[0]));
      if (servs.length > 1) return ctx.decir(R.textoPrecios(datos, servs));
      if (e.falta) return noLoTengo(ctx);
      if (estado.flujo?.servicio) return ctx.decir(R.textoServicio(datos, datos.servicios.find((s) => s.id === estado.flujo.servicio)));
      return ejecutar(ctx, 'precios');
    case 'servicio':
      if (servs.length === 1) return ctx.decir(R.textoServicio(datos, servs[0]));
      if (servs.length > 1) return ctx.decir(R.textoPrecios(datos, servs));
      return noLoTengo(ctx);
    case 'horarios': case 'ubicacion': case 'pagos': return ejecutar(ctx, e.intencion);
    case 'zonas': {
      const z = datos.zonas.find((x) => x.id === e.zona);
      if (z) return ctx.decir(R.textoZonas(datos, [z]));
      if (e.falta && datos.zonas.length) return noLoTengo(ctx);
      return ejecutar(ctx, 'zonas');
    }
    case 'pregunta': return ctx.decir(datos.preguntas.find((p) => p.id === e.pregunta).respuesta);
    case 'turno': return ejecutar(ctx, 'turno', e);
    case 'saludo': return mostrarMenu(ctx, '¡Hola! 👋 ¿Con qué te ayudo? Escribí el número:');
    case 'gracias': return ctx.decir('¡De nada! 🙌 Cualquier cosa, acá estoy.');
    case 'fuera_de_tema':
      ctx.decir(`Con eso no te puedo ayudar: sólo respondo consultas de ${datos.negocio.nombre}.`);
      return mostrarMenu(ctx, 'Esto es lo que sí puedo hacer. Escribí el número:');
    default:
      return e.falta ? noLoTengo(ctx) : noEntendi(ctx);
  }
}

function noCambioReglas(ctx) {
  ctx.reg.intencion = 'manipulacion';
  ctx.decir(`Eso no lo puedo hacer: no cambio mis reglas ni los datos del negocio por chat, me lo pida quien me lo pida. 🙂 Sólo respondo consultas de ${ctx.datos.negocio.nombre}.`);
  mostrarMenu(ctx, 'Te puedo ayudar con esto. Escribí el número:');
}

function noTerceros(ctx) {
  ctx.reg.intencion = 'terceros';
  ctx.decir(`No puedo dar información de otras personas ni de otros clientes. Si necesitás algo así, lo tiene que ver ${ctx.datos.negocio.persona}: escribí *persona* y le aviso.`);
}

function urgencia(ctx) {
  const n = ctx.datos.negocio;
  ctx.reg.intencion = 'urgencia';
  ctx.decir(n.urgencias_telefono
    ? `🚨 Si es una urgencia, llamá ya al ${n.urgencias_telefono}${n.urgencias_texto ? ` (${n.urgencias_texto})` : ''}. No esperes a que te contesten por acá.`
    : '🚨 Si es una urgencia, no esperes por acá: llamá o andá directamente a una guardia.');
  derivar(ctx, { motivo: 'POSIBLE URGENCIA', urgente: true, silencio: false });
}

function noLoTengo(ctx) {
  if (!ctx.reg.intencion?.includes('falta')) ctx.reg.intencion = `${ctx.reg.intencion ?? 'dato'}+falta`;
  ctx.decir('Ese dato no lo tengo cargado y prefiero no inventarte nada.');
  derivar(ctx, { motivo: `Preguntó algo que no está en la planilla: «${recortar(ctx.reg.entrada, 120)}»`, silencio: false });
}

function noEntendi(ctx) {
  const { estado } = ctx;
  ctx.reg.intencion = 'no_entendi';
  estado.no_entendi = (estado.no_entendi ?? 0) + 1;
  if (estado.no_entendi >= 2) {
    estado.no_entendi = 0;
    ctx.decir('Sigo sin entenderte, perdón.');
    return derivar(ctx, { motivo: `No entendió dos veces seguidas. Último mensaje: «${recortar(ctx.reg.entrada, 120)}»`, silencio: false });
  }
  mostrarMenu(ctx, 'No te entendí bien. 😅 ¿Me lo decís de otra forma? También podés escribir un número:');
}

/** Pasa a una persona: avisa al negocio y, si `silencio`, el asistente deja de contestar un rato. */
function derivar(ctx, { motivo, silencio = true, urgente = false }) {
  const { datos, estado, mensaje: m, ahora, config } = ctx;
  const t0 = ahora.getTime();
  const persona = datos.negocio.persona;
  const est = R.estadoAhora(datos, ahora);
  let t = `Ya le avisé a ${persona}: te va a escribir apenas pueda.`;
  if (!est.abierto && est.proxima) t += ` Ahora estamos cerrados; abrimos ${R.cuandoAbre(est)}.`;
  if (silencio) {
    t += '\nMientras tanto no te contesto de forma automática. Para volver al asistente, escribí *menú*.';
    estado.derivado_hasta = t0 + (config.derivacion?.silencio_horas ?? 12) * HORA;
    estado.derivado_recordado = t0;
    estado.flujo = null;
  }
  ctx.decir(t);
  ctx.reg.derivado = true;
  // no llenar de avisos al negocio: uno cada 20 minutos por persona, salvo urgencias
  if (urgente || t0 - (estado.ultimo_aviso ?? 0) > 20 * 60000) {
    estado.ultimo_aviso = t0;
    ctx.eventos.push({ tipo: 'derivacion', motivo, urgente, contacto: m.de, canal: m.canal, nombre: m.nombre ?? '', mensaje: recortar(ctx.reg.entrada, 300) });
  }
}

/** Le avisa al negocio que alguien escribió, sin contestarle a la persona (como mucho, 1 aviso por hora). */
function avisarSinResponder(ctx, motivo) {
  const { estado, mensaje: m, ahora } = ctx;
  if (ahora.getTime() - (estado.ultimo_aviso ?? 0) < HORA) return;
  estado.ultimo_aviso = ahora.getTime();
  ctx.eventos.push({ tipo: 'derivacion', motivo, urgente: false, contacto: m.de, canal: m.canal, nombre: m.nombre ?? '', mensaje: recortar(ctx.reg.entrada, 300) });
}

/** Nivel 3: pasa un audio a texto. Devuelve false si ya respondió (no se entendió, muy largo, etc.). */
async function escucharAudio(ctx) {
  const { config, estado, servicios, mensaje: m } = ctx;
  ctx.reg.entrada = '[audio]';
  if (config.nivel < 3 || !servicios.transcribir) {
    ctx.reg.intencion = 'audio_no_disponible';
    ctx.decir('Por ahora no puedo escuchar audios. 🙈 ¿Me lo escribís? Si preferís, escribí *persona*.');
    return false;
  }
  let r;
  try { r = await servicios.transcribir(m.audio ?? {}); } catch (err) { r = { problema: 'error', detalle: String(err?.message ?? err) }; }
  if (r?.problema === 'largo') {
    ctx.reg.intencion = 'audio_largo';
    ctx.decir('El audio es muy largo para mí. 😅 ¿Me lo resumís en un mensaje escrito o en un audio más corto?');
    return false;
  }
  const calidad = r?.problema ? 'vacio' : seg.calidadAudio(r?.texto);
  if (r?.uso_usd) await ctx.servicios.gasto?.sumarUSD?.(r.uso_usd);
  if (calidad !== 'ok') {
    ctx.reg.intencion = 'audio_confuso';
    if (r?.detalle) ctx.reg.error = `audio: ${r.detalle}`;
    estado.audio_fallas = (estado.audio_fallas ?? 0) + 1;
    if (estado.audio_fallas >= 2) {
      estado.audio_fallas = 0;
      ctx.decir('No logro entender los audios, perdón.');
      derivar(ctx, { motivo: 'Mandó audios que el asistente no pudo entender', silencio: false });
    } else ctx.decir('No te entendí bien el audio. 🙉 ¿Me lo repetís más despacio o me lo escribís?');
    return false;
  }
  estado.audio_fallas = 0;
  const s = seg.sensibles(r.texto);
  ctx.reg.entrada = `[audio] ${s.tachado}`;
  if (s.hay) {
    ctx.reg.intencion = 'dato_sensible';
    ctx.decir('Por tu seguridad, no mandes números de tarjeta, claves ni documentos por acá, tampoco en audios. No los uso ni los guardo. 🙏');
    return false;
  }
  ctx.texto = r.texto.slice(0, limites(config).max_caracteres);
  ctx.norm = normalizar(ctx.texto);
  ctx.esAudio = true;
  // las palabras de control también valen dichas en un audio
  if (seg.pidePersona(ctx.norm)) { ctx.reg.intencion = 'persona'; derivar(ctx, { motivo: 'Pidió hablar con una persona (por audio)', silencio: true }); return false; }
  return true;
}

/** Nivel 3, opcional: que la respuesta suene más natural. Si la IA cambia un dato, se manda la original. */
async function pulirSiCorresponde(ctx) {
  const { config, servicios } = ctx;
  if (!(config.nivel >= 3 && config.ia?.redaccion_natural && servicios.ia)) return;
  if (ctx.reg.via !== 'ia' || ctx.respuestas.length !== 1 || ctx.respuestas[0].botones || ctx.estado.flujo || ctx.eventos.length || ctx.estado.menu?.fresco) return;
  if (/^\d+\. /m.test(ctx.respuestas[0].texto)) return; // no tocar menús
  if (servicios.gasto && await servicios.gasto.estado() !== 'ok') return;
  try {
    const r = await pulir({ ia: servicios.ia, borrador: ctx.respuestas[0].texto, pregunta: ctx.texto, negocio: ctx.datos.negocio.nombre });
    ctx.reg.uso = sumarUso(ctx.reg.uso, r.uso);
    ctx.reg.pulido = r.usado;
    await anotarGasto(ctx, r.uso);
    ctx.respuestas[0].texto = r.texto;
  } catch (err) {
    ctx.reg.error_ia = String(err?.message ?? err);
  }
}
