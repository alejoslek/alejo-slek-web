// Turnos (nivel 3). Los pasos los lleva el código, no la IA:
// servicio → día → hora libre → nombre → confirmar. La agenda sólo dice qué
// horarios están ocupados (nunca de quién), y el asistente no puede borrar turnos.

import { partesAR, sumarDias, diaSemana, fechaLinda, horaLinda, fechaEnTexto, horaEnTexto, nombreEnTexto, limpiarNombre, palabras, aInstante, mejores, DIAS_LINDOS } from './texto.js';
import { diceSi, diceNo } from './seguridad.js';

const cfg = (config) => ({ cada_min: 30, anticipacion_horas: 1, max_dias: 30, modo: 'a_confirmar', ...(config.turnos ?? {}) });

/** Horarios libres de un día para un servicio de `duracion` minutos. */
export function huecosDelDia({ datos, config, fecha, duracion, ocupados, ahora }) {
  const t = cfg(config);
  const { iso: hoy } = partesAR(ahora);
  if (fecha < hoy || fecha > sumarDias(hoy, t.max_dias)) return [];
  if (datos.cierres.some((c) => c.fecha === fecha)) return [];
  const libres = [];
  for (const [abre, cierra] of datos.horarios[diaSemana(fecha)].franjas) {
    for (let m = abre; m + duracion <= cierra; m += t.cada_min) {
      if (aInstante(fecha, m).getTime() - ahora.getTime() < t.anticipacion_horas * 3600000) continue;
      if (ocupados.some((o) => o.fecha === fecha && m < o.fin && m + duracion > o.inicio)) continue;
      libres.push(m);
    }
  }
  return libres;
}

function porQueNo({ datos, config, fecha, ahora }) {
  const t = cfg(config);
  const { iso: hoy } = partesAR(ahora);
  if (fecha < hoy) return 'Esa fecha ya pasó.';
  if (fecha > sumarDias(hoy, t.max_dias)) return `Sólo puedo anotar turnos hasta dentro de ${t.max_dias} días.`;
  const cierre = datos.cierres.find((c) => c.fecha === fecha);
  if (cierre) return `El ${fechaLinda(fecha)} estamos cerrados${cierre.motivo ? ` (${cierre.motivo})` : ''}.`;
  if (!datos.horarios[diaSemana(fecha)].franjas.length) return `Los ${DIAS_LINDOS[diaSemana(fecha)]}${diaSemana(fecha) === 0 || diaSemana(fecha) === 6 ? 's' : ''} estamos cerrados.`;
  return `Para el ${fechaLinda(fecha)} ya no queda lugar.`;
}

const enFranja = (min, franja) => (franja === 'manana' ? min < 13 * 60 : franja === 'tarde' ? min >= 13 * 60 : true);

/**
 * Atiende un mensaje dentro del pedido de turno.
 * @param e       lo que entendió la IA (o null si todavía no se le preguntó)
 * @param opc     { inicio: recién arranca, ultimo: ya no hay a quién más preguntarle }
 * @returns 'ok' si respondió, 'nada' si no encontró nada útil en el mensaje (y no respondió)
 */
export async function manejarTurno(ctx, e = null, opc = {}) {
  const { datos, config, estado, ahora } = ctx;
  const n = ctx.norm, texto = ctx.texto;
  const persona = datos.negocio.persona;
  const reservables = datos.servicios.filter((s) => s.reservable);
  const { iso: hoy } = partesAR(ahora);

  if (!reservables.length || !ctx.servicios.agenda) {
    estado.flujo = null;
    ctx.decir(`Los turnos los da ${persona}.`);
    ctx.derivar({ motivo: 'Pidió un turno', silencio: false });
    return 'ok';
  }

  if (!estado.flujo) {
    const tp = estado.turno_pendiente;
    const cambia = /\b(cancel\w+|anul\w+|cambi\w+|reprogram\w+|mover|pasar|suspend\w+)\b/.test(n);
    if (tp && aInstante(tp.fecha, tp.hora) > ahora) {
      ctx.reg.intencion = 'turno_ya_pedido';
      ctx.decir(`Ya tenés un turno pedido: ${tp.servicio}, el ${fechaLinda(tp.fecha)} a las ${horaLinda(tp.hora)}. Para cambiarlo, cancelarlo o sacar otro te paso con ${persona}.`);
      ctx.derivar({ motivo: 'Quiere cambiar, cancelar o sumar un turno', silencio: false });
      return 'ok';
    }
    if (cambia) {
      ctx.decir(`Cambiar o cancelar un turno lo hace ${persona}, así no hay errores.`);
      ctx.derivar({ motivo: 'Quiere cambiar o cancelar un turno', silencio: false });
      return 'ok';
    }
    estado.flujo = { tipo: 'turno', servicio: null, fecha: null, hora: null, franja: null, nombre: null, espera: null, opciones: null, candidatos: null, flojos: 0 };
  }
  const f = estado.flujo;

  // ── 1) ¿qué trae este mensaje? ──
  let tomo = false;
  let motivoHora = '';
  const num = /^\d{1,2}$/.test(n) ? Number(n) : null;
  const boton = ctx.mensaje.boton;

  if (f.espera === 'confirmar' && (diceSi(n) || boton === 'confirmar')) return reservar(ctx, f);
  if (f.espera === 'confirmar' && (diceNo(n) || boton === 'cambiar')) {
    f.fecha = null; f.hora = null; f.franja = null; tomo = true;
  } else if (f.opciones && num && num >= 1 && num <= f.opciones.valores.length) {
    const v = f.opciones.valores[num - 1];
    if (f.opciones.de === 'servicio') f.servicio = v;
    if (f.opciones.de === 'fecha') { f.fecha = v; f.hora = null; }
    if (f.opciones.de === 'hora') f.hora = v;
    tomo = true;
  } else if (f.espera === 'hora' && num && num >= 7 && num <= 22) {
    f.hora = num * 60; tomo = true;
  } else {
    let cand = (e?.servicios ?? []).map((id) => datos.servicios.find((s) => s.id === id)).filter((s) => s?.reservable);
    if (!cand.length) cand = mejores(reservables, palabras(texto));
    if (cand.length === 1) { if (f.servicio !== cand[0].id) { f.servicio = cand[0].id; tomo = true; } }
    else if (cand.length > 1 && !f.servicio) { f.candidatos = cand.map((s) => s.id); tomo = true; }

    const fecha = fechaEnTexto(n, hoy) ?? e?.fecha ?? null;
    if (fecha) {
      if (fecha !== f.fecha) f.hora = null;
      f.fecha = fecha; tomo = true;
      // "el viernes", dicho un viernes cuando ya no queda lugar hoy, quiere decir el viernes que viene
      f.porDiaDeSemana = /\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/.test(n) && !/\bhoy\b/.test(n);
    }
    const h = horaEnTexto(n) ?? (e?.hora != null ? { min: e.hora } : e?.franja ? { franja: e.franja } : null);
    if (h?.min != null) { f.hora = h.min; tomo = true; }
    else if (h?.franja) { f.franja = h.franja; tomo = true; }

    const dicho = nombreEnTexto(texto) ?? e?.nombre ?? null;
    if (dicho) { f.nombre = dicho; tomo = true; }
    else if (f.espera === 'nombre' && !tomo && !/\d/.test(texto) && texto.trim().split(/\s+/).length <= 3) {
      const limpio = limpiarNombre(texto);
      if (limpio) { f.nombre = limpio; tomo = true; }
    }
  }

  if (!tomo && !opc.inicio) {
    if (!opc.ultimo) return 'nada';
    f.flojos++;
    if (f.flojos >= 3) {
      estado.flujo = null;
      ctx.decir('No estoy logrando tomarte el turno, perdón.');
      ctx.derivar({ motivo: 'No pudo tomar el turno por el asistente', silencio: false });
      return 'ok';
    }
  } else f.flojos = 0;

  // ── 2) ¿qué falta? ──
  if (!f.servicio) {
    if (reservables.length === 1) f.servicio = reservables[0].id;
    else {
      const lista = (f.candidatos?.length > 1 ? f.candidatos.map((id) => datos.servicios.find((s) => s.id === id)) : reservables).slice(0, 9);
      f.opciones = { de: 'servicio', valores: lista.map((s) => s.id) };
      f.espera = 'servicio';
      ctx.decir(`¿Para qué es el turno?\n${lista.map((s, i) => `${i + 1}. ${s.nombre}`).join('\n')}`);
      return 'ok';
    }
  }
  const s = datos.servicios.find((x) => x.id === f.servicio);
  const t = cfg(config);

  let ocupados;
  try {
    ocupados = await ctx.servicios.agenda.ocupados(hoy, sumarDias(hoy, t.max_dias));
  } catch (err) {
    estado.flujo = null;
    ctx.reg.error = `agenda: ${err.message}`;
    ctx.decir('En este momento no puedo ver la agenda.');
    ctx.derivar({ motivo: 'Falló la agenda al pedir un turno', silencio: false });
    return 'ok';
  }
  const libresDe = (fecha) => huecosDelDia({ datos, config, fecha, duracion: s.duracion, ocupados, ahora });
  const proximosDias = () => {
    const dias = [];
    for (let i = 0; i <= t.max_dias && dias.length < 3; i++) {
      const fecha = sumarDias(hoy, i);
      const libres = libresDe(fecha).filter((m) => enFranja(m, f.franja));
      if (libres.length) dias.push(fecha);
    }
    return dias;
  };
  const ofrecerDias = (antes) => {
    const dias = proximosDias();
    if (!dias.length) {
      estado.flujo = null;
      ctx.decir(`${antes ? antes + ' ' : ''}No encuentro lugar en los próximos ${t.max_dias} días.`);
      ctx.derivar({ motivo: `Sin lugar en la agenda para ${s.nombre}`, silencio: false });
      return 'ok';
    }
    f.opciones = { de: 'fecha', valores: dias };
    f.espera = 'fecha';
    ctx.decir(`${antes ? antes + '\n' : ''}¿Qué día te queda bien para ${s.nombre}? Los próximos con lugar${f.franja ? ` a la ${f.franja === 'manana' ? 'mañana' : 'tarde'}` : ''}:\n${dias.map((d, i) => `${i + 1}. ${fechaLinda(d)}`).join('\n')}\nO decime otro día.`);
    return 'ok';
  };

  if (!f.fecha) return ofrecerDias('');
  if (f.fecha === hoy && f.porDiaDeSemana && !libresDe(hoy).length) f.fecha = sumarDias(hoy, 7);
  f.porDiaDeSemana = false;
  const libres = libresDe(f.fecha);
  if (!libres.length) {
    const motivo = porQueNo({ datos, config, fecha: f.fecha, ahora });
    f.fecha = null; f.hora = null;
    return ofrecerDias(motivo);
  }
  if (f.hora != null && !libres.includes(f.hora)) {
    const abierto = datos.horarios[diaSemana(f.fecha)].franjas.some(([a, c]) => f.hora >= a && f.hora + s.duracion <= c);
    motivoHora = abierto ? `El ${fechaLinda(f.fecha)} a las ${horaLinda(f.hora)} ya está ocupado (o es demasiado pronto).` : `A las ${horaLinda(f.hora)} no atendemos el ${fechaLinda(f.fecha)}.`;
    f.hora = null;
  }
  if (f.hora == null) {
    let lista = libres.filter((m) => enFranja(m, f.franja));
    let nota = '';
    if (!lista.length) { lista = libres; nota = `A la ${f.franja === 'manana' ? 'mañana' : 'tarde'} no queda lugar ese día. `; f.franja = null; }
    const muestra = lista.slice(0, 8);
    f.opciones = { de: 'hora', valores: muestra };
    f.espera = 'hora';
    ctx.decir(`${motivoHora ? motivoHora + '\n' : ''}${nota}Horarios libres el ${fechaLinda(f.fecha)}:\n${muestra.map((m, i) => `${i + 1}. ${horaLinda(m)}`).join('\n')}${lista.length > muestra.length ? '\nHay más tarde también: decime la hora que prefieras.' : ''}\n¿Cuál te queda bien? (o decime otro día)`);
    return 'ok';
  }
  if (!f.nombre) {
    f.opciones = null;
    f.espera = 'nombre';
    ctx.decir('¿A nombre de quién anoto el turno?');
    return 'ok';
  }
  f.opciones = null;
  f.espera = 'confirmar';
  ctx.decir(`Te anoto:\n• ${s.nombre}\n• ${fechaLinda(f.fecha)} a las ${horaLinda(f.hora)}\n• A nombre de ${f.nombre}\n\n¿Confirmo?\n1. Sí\n2. Cambiar el día o la hora`, { botones: [{ id: 'confirmar', titulo: 'Sí, confirmo' }, { id: 'cambiar', titulo: 'Cambiar' }] });
  return 'ok';
}

async function reservar(ctx, f) {
  const { datos, config, estado, ahora, mensaje } = ctx;
  const t = cfg(config);
  const s = datos.servicios.find((x) => x.id === f.servicio);
  const persona = datos.negocio.persona;
  const aConfirmar = t.modo !== 'directo';
  try {
    const { iso: hoy } = partesAR(ahora);
    const ocupados = await ctx.servicios.agenda.ocupados(hoy, sumarDias(hoy, t.max_dias));
    if (!huecosDelDia({ datos, config, fecha: f.fecha, duracion: s.duracion, ocupados, ahora }).includes(f.hora)) {
      f.hora = null; f.espera = null;
      ctx.decir('Uy, justo se ocupó ese horario.');
      return manejarTurno(ctx, {}, { inicio: true });
    }
    const r = await ctx.servicios.agenda.reservar({
      fecha: f.fecha, inicio: f.hora, duracion: s.duracion,
      titulo: `${aConfirmar ? 'A CONFIRMAR · ' : ''}${s.nombre} · ${f.nombre}`,
      detalle: `Pedido por ${mensaje.canal} (${mensaje.de}). Anotado por el asistente automático.`,
    });
    if (!r?.ok) throw new Error(r?.motivo ?? 'la agenda no confirmó');
  } catch (err) {
    estado.flujo = null;
    ctx.reg.error = `agenda: ${err.message}`;
    ctx.decir('No pude anotar el turno en la agenda.');
    ctx.derivar({ motivo: `Falló al anotar un turno: ${s.nombre}, ${fechaLinda(f.fecha)} ${horaLinda(f.hora)}, ${f.nombre}`, silencio: false });
    return 'ok';
  }
  estado.turno_pendiente = { fecha: f.fecha, hora: f.hora, servicio: s.nombre, nombre: f.nombre };
  estado.flujo = null;
  ctx.reg.intencion = 'turno_anotado';
  ctx.eventos.push({ tipo: 'turno', servicio: s.nombre, fecha: f.fecha, hora: horaLinda(f.hora), nombre: f.nombre, a_confirmar: aConfirmar, contacto: mensaje.de, canal: mensaje.canal });
  ctx.decir(aConfirmar
    ? `Listo ✅ Te anoté ${s.nombre} para el ${fechaLinda(f.fecha)} a las ${horaLinda(f.hora)}, a nombre de ${f.nombre}.\nQueda *A CONFIRMAR*: ${persona} te lo confirma apenas lo vea.`
    : `Listo ✅ Quedó reservado: ${s.nombre}, el ${fechaLinda(f.fecha)} a las ${horaLinda(f.hora)}, a nombre de ${f.nombre}.\nSi no podés venir, avisanos por acá.`);
  return 'ok';
}

/** Recordatorio corto para retomar el turno después de contestar otra cosa. */
export function retomarTurno(ctx) {
  const f = ctx.estado.flujo;
  if (!f) return;
  const falta = { servicio: 'para qué es', fecha: 'qué día', hora: 'a qué hora', nombre: 'a nombre de quién', confirmar: 'si lo confirmo (1 sí, 2 cambiar)' }[f.espera] ?? 'los datos';
  ctx.decir(`Seguimos con tu turno cuando quieras: me falta saber ${falta}. Para dejarlo, escribí *cancelar*.`);
}
