// Las respuestas que ve el cliente. Son plantillas: cada precio, horario o
// dirección que aparece acá sale de la planilla. La IA no escribe estos textos.

import { pesos, horaLinda, partesAR, sumarDias, diaSemana, fechaLinda, DIAS_LINDOS, normalizar } from './texto.js';

const PLURAL = ['Domingos', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábados'];

export function lineaServicio(s) {
  let precio;
  if (s.consultar || s.precio === null) precio = 'a consultar';
  else precio = (s.desde ? 'desde ' : '') + pesos(s.precio);
  return `• ${s.nombre}: ${precio}`;
}

export function textoPrecios(datos, lista = datos.servicios) {
  const lineas = lista.map(lineaServicio);
  const nota = datos.negocio.nota_precios ? `\n\n${datos.negocio.nota_precios}` : '';
  return `${lista.length === datos.servicios.length ? 'Estos son los precios:' : 'Esto es lo que tengo:'}\n${lineas.join('\n')}${nota}`;
}

export function textoServicio(datos, s) {
  let t = lineaServicio(s).slice(2);
  if (s.detalle) t += `\n${s.detalle}`;
  if (s.duracion) t += `\nDura unos ${s.duracion} minutos.`;
  if (s.consultar) t += `\nEse precio lo confirma ${datos.negocio.persona}.`;
  else if (datos.negocio.nota_precios) t += `\n${datos.negocio.nota_precios}`;
  return t;
}

function franjasTexto(franjas) {
  if (!franjas.length) return 'cerrado';
  return franjas.map(([a, c]) => `${horaLinda(a)} a ${horaLinda(c)}`).join(' y ');
}

/** Agrupa días seguidos con el mismo horario: "Lunes a viernes: 9:00 a 13:00 y 16:00 a 20:30" */
export function lineasHorario(datos) {
  const orden = [1, 2, 3, 4, 5, 6, 0];
  const grupos = [];
  for (const d of orden) {
    const t = franjasTexto(datos.horarios[d].franjas);
    const ult = grupos[grupos.length - 1];
    if (ult && ult.texto === t) ult.dias.push(d); else grupos.push({ texto: t, dias: [d] });
  }
  return grupos.map((g) => {
    const nombre = g.dias.length === 1 ? PLURAL[g.dias[0]] : `${PLURAL[g.dias[0]]} a ${DIAS_LINDOS[g.dias[g.dias.length - 1]]}`;
    return `${nombre}: ${g.texto}`;
  });
}

const cierreDe = (datos, iso) => datos.cierres.find((c) => c.fecha === iso);

/** ¿Está abierto en este instante? y cuándo abre la próxima vez */
export function estadoAhora(datos, ahora) {
  const { iso, min } = partesAR(ahora);
  if (!cierreDe(datos, iso)) {
    for (const [a, c] of datos.horarios[diaSemana(iso)].franjas) if (min >= a && min < c) return { abierto: true, hasta: c };
  }
  for (let i = 0; i < 15; i++) {
    const f = sumarDias(iso, i);
    if (cierreDe(datos, f)) continue;
    for (const [a] of datos.horarios[diaSemana(f)].franjas) {
      if (i > 0 || a > min) return { abierto: false, proxima: { iso: f, min: a, dias: i } };
    }
  }
  return { abierto: false, proxima: null };
}

export function cuandoAbre(est) {
  if (!est.proxima) return '';
  const { iso, min, dias } = est.proxima;
  const dia = dias === 0 ? 'hoy' : dias === 1 ? 'mañana' : `el ${fechaLinda(iso)}`;
  return `${dia} a las ${horaLinda(min)}`;
}

export function textoHorarios(datos, ahora) {
  const est = estadoAhora(datos, ahora);
  const { iso } = partesAR(ahora);
  let t = `Nuestros horarios:\n${lineasHorario(datos).join('\n')}`;
  const notas = datos.horarios.filter((h) => h.nota).map((h) => `${PLURAL[h.dia]}: ${h.nota}`);
  if (notas.length) t += `\n${notas.join('\n')}`;
  const proximos = datos.cierres.filter((c) => c.fecha >= iso && c.fecha <= sumarDias(iso, 30)).sort((a, b) => a.fecha.localeCompare(b.fecha));
  if (proximos.length) t += `\n\nCerramos: ${proximos.map((c) => `${fechaLinda(c.fecha)}${c.motivo ? ` (${c.motivo})` : ''}`).join(', ')}.`;
  t += est.abierto ? `\n\nAhora estamos abiertos, hasta las ${horaLinda(est.hasta)}.` : `\n\nAhora está cerrado.${est.proxima ? ` Abrimos ${cuandoAbre(est)}.` : ''}`;
  return t;
}

export function textoUbicacion(datos) {
  const n = datos.negocio;
  if (!n.direccion) return null;
  let t = `Estamos en ${n.direccion}.`;
  if (n.como_llegar) t += `\n${n.como_llegar}`;
  if (n.mapa) t += `\nMapa: ${n.mapa}`;
  return t;
}

export function textoPagos(datos) {
  if (!datos.pagos.length) return null;
  return `Medios de pago:\n${datos.pagos.map((p) => `• ${p.medio}${p.detalle ? `: ${p.detalle}` : ''}`).join('\n')}`;
}

export function lineaZona(z) {
  const costo = z.gratis ? 'sin cargo' : z.consultar ? 'costo a consultar' : pesos(z.costo);
  return `• ${z.nombre}: ${costo}${z.demora ? ` · ${z.demora}` : ''}${z.nota ? ` · ${z.nota}` : ''}`;
}

export function textoZonas(datos, lista = datos.zonas) {
  if (!datos.zonas.length) return null;
  return `${lista.length === datos.zonas.length ? 'Zonas a las que llegamos:' : 'Para esa zona:'}\n${lista.map(lineaZona).join('\n')}`;
}

/** Opciones del menú principal según lo que tenga cargado el negocio y el nivel. */
export function opcionesMenu(datos, config) {
  const o = [{ id: 'precios', titulo: 'Precios' }, { id: 'horarios', titulo: 'Horarios' }];
  if (datos.negocio.direccion) o.push({ id: 'ubicacion', titulo: 'Cómo llegar' });
  if (datos.pagos.length) o.push({ id: 'pagos', titulo: 'Medios de pago' });
  if (datos.zonas.length) o.push({ id: 'zonas', titulo: 'Envíos y zonas' });
  if (datos.preguntas.length) o.push({ id: 'preguntas', titulo: 'Preguntas frecuentes' });
  const reserva = config.nivel >= 3 && config.turnos?.activo && datos.servicios.some((s) => s.reservable);
  if (reserva || datos.negocio.link_turnos) o.push({ id: 'turno', titulo: 'Pedir un turno' });
  o.push({ id: 'persona', titulo: 'Hablar con una persona' });
  return o;
}

export function textoMenu(opciones, encabezado = '¿Con qué te ayudo? Escribí el número:') {
  return `${encabezado}\n${opciones.map((o, i) => `${i + 1}. ${o.titulo}`).join('\n')}`;
}

export function avisoInicial(datos, config) {
  const n = datos.negocio;
  const p = config.privacidad ?? {};
  const usaIA = config.nivel >= 2;
  let t = `¡Hola! 👋 Soy el asistente automático de ${n.nombre}. Te paso al toque precios, horarios y cómo llegar. Si preferís hablar con una persona, escribí *persona* cuando quieras.`;
  t += `\n\n🔒 Antes de seguir: guardamos esta conversación hasta ${config.registro?.dias ?? 30} días para poder atenderte`;
  t += usaIA ? `, y tus mensajes pasan por servicios de afuera de Argentina (${p.proveedores ?? 'mensajería e inteligencia artificial'}) sólo para entenderte y responderte.` : `, en servicios de afuera de Argentina (${p.proveedores ?? 'mensajería y servidor'}).`;
  t += ' No mandes datos de salud, tarjetas ni claves. Para pedir que borremos tus datos escribí *borrar mis datos*; para no recibir más respuestas automáticas, *baja*.';
  if (n.privacidad_link) t += `\nMás info: ${n.privacidad_link}`;
  return t;
}

export const PREGUNTA_CONSENTIMIENTO = '¿Seguimos?\n1. Sí, acepto\n2. Prefiero que me atienda una persona';
export const BOTONES_CONSENTIMIENTO = [{ id: 'acepto', titulo: 'Sí, acepto' }, { id: 'persona', titulo: 'Una persona' }];

/** ¿En qué sección cae un mensaje? Sólo por palabras sueltas (nivel 1 y respaldo si la IA falla). */
export function seccionPorPalabra(texto) {
  const n = normalizar(texto);
  if (/\b(turno|turnos|reservar?|reserva|agendar|cita)\b/.test(n)) return 'turno';
  if (/\b(precio|precios|cuanto (me |te |les )?(sale|salen|cuesta|cuestan|vale|valen|cobran|cobras|cobra|esta|estan)|valor|valores|tarifa|tarifas|lista de precios)\b/.test(n)) return 'precios';
  if (/\b(horario|horarios|a que hora|hasta que hora|abren|abierto|abiertos|cierran|cerrado|atienden)\b/.test(n)) return 'horarios';
  if (/\b(direccion|donde estan|donde queda|donde quedan|como llego|como llegar|ubicacion|mapa)\b/.test(n)) return 'ubicacion';
  if (/\b(pago|pagos|pagar|tarjeta|tarjetas|efectivo|transferencia|mercado pago|debito|credito|cuotas|alias)\b/.test(n)) return 'pagos';
  if (/\b(envio|envios|envian|delivery|zona|zonas|a domicilio|llegan)\b/.test(n)) return 'zonas';
  if (/\b(preguntas|dudas|faq)\b/.test(n)) return 'preguntas';
  return null;
}
