// Lee la planilla del negocio (una pestaña = una lista de filas) y la revisa.
// Regla dura del asistente: todo dato concreto sale de acá. Si la planilla tiene
// un error, no se activa (o se sigue usando la última versión buena).

import { normalizar, palabras, leerPrecio, leerHora, horaLinda, leerFechaCelda, DIAS, DIAS_LINDOS, pesos } from './texto.js';

export const PESTANAS = ['Negocio', 'Servicios', 'Horarios', 'Cierres', 'Preguntas', 'Zonas', 'Pagos'];

/** CSV → filas (lista de listas). Respeta comillas y saltos de línea adentro de comillas. */
export function leerCSV(texto) {
  const filas = [];
  let fila = [], celda = '', enComillas = false;
  const t = String(texto ?? '').replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (enComillas) {
      if (c === '"' && t[i + 1] === '"') { celda += '"'; i++; }
      else if (c === '"') enComillas = false;
      else celda += c;
    } else if (c === '"') enComillas = true;
    else if (c === ',') { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(celda); celda = '';
      filas.push(fila); fila = [];
    } else celda += c;
  }
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  return filas;
}

const clave = (s) => normalizar(s).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const txt = (v) => String(v ?? '').trim();
const esSi = (v) => /^(si|s|x|1|true|verdadero|ok)$/.test(normalizar(v));
const esNo = (v) => /^(no|n|0|false|falso)$/.test(normalizar(v));

/** Filas con encabezado → lista de objetos {columna: valor, _fila: número de fila en la planilla} */
function comoObjetos(filas) {
  if (!filas?.length) return [];
  const cab = filas[0].map(clave);
  const salida = [];
  for (let i = 1; i < filas.length; i++) {
    const f = filas[i];
    if (!f || f.every((c) => txt(c) === '')) continue;
    const o = { _fila: i + 1 };
    cab.forEach((k, j) => { if (k) o[k] = txt(f[j]); });
    salida.push(o);
  }
  return salida;
}

const col = (o, ...nombres) => { for (const n of nombres) if (o[n] !== undefined && o[n] !== '') return o[n]; return ''; };
const listaDe = (v) => txt(v).split(/[,;]/).map((x) => normalizar(x)).filter(Boolean);

/**
 * Arma los datos del negocio a partir de las pestañas y los revisa.
 * @param hojas  { Negocio: [[...]], Servicios: [[...]], ... }
 * @returns { datos, errores: [texto], avisos: [texto] }   (con errores no se activa)
 */
export function armarDatos(hojas, { anio = new Date().getUTCFullYear() } = {}) {
  const errores = [], avisos = [];
  const hoja = (nombre) => {
    const k = Object.keys(hojas ?? {}).find((x) => clave(x) === clave(nombre));
    return k ? hojas[k] : null;
  };

  // ── Negocio ──
  const negocio = {};
  const hN = hoja('Negocio');
  if (!hN) errores.push('Falta la pestaña «Negocio».');
  else {
    for (let i = 0; i < hN.length; i++) {
      const k = clave(hN[i]?.[0]);
      if (!k || k === 'dato') continue;
      negocio[k] = txt(hN[i][1]);
    }
    if (!negocio.nombre) errores.push('Negocio: falta el «nombre» del negocio.');
    if (!negocio.persona) { avisos.push('Negocio: no dice quién atiende («persona»). Voy a decir «una persona del equipo».'); negocio.persona = 'una persona del equipo'; }
    if (!negocio.direccion) avisos.push('Negocio: no hay «direccion». No voy a poder decir cómo llegar.');
    for (const k of ['mapa', 'link_turnos', 'privacidad_link', 'web']) {
      if (negocio[k] && !/^https:\/\/\S+$/.test(negocio[k])) errores.push(`Negocio: «${k}» tiene que ser un link que empiece con https:// (dice «${negocio[k]}»).`);
    }
    negocio.urgencias_palabras = listaDe(negocio.urgencias_palabras);
  }

  // ── Servicios ──
  const servicios = [];
  const hS = hoja('Servicios');
  if (!hS) errores.push('Falta la pestaña «Servicios».');
  else {
    const vistos = new Map();
    for (const o of comoObjetos(hS)) {
      const nombre = col(o, 'servicio', 'producto', 'nombre');
      const donde = `Servicios, fila ${o._fila}${nombre ? ` («${nombre}»)` : ''}`;
      if (esNo(col(o, 'activo'))) continue;
      if (!nombre) { errores.push(`${donde}: falta el nombre del servicio.`); continue; }
      const kn = normalizar(nombre);
      if (vistos.has(kn)) { errores.push(`${donde}: está repetido (también en la fila ${vistos.get(kn)}). Dejá uno solo.`); continue; }
      vistos.set(kn, o._fila);

      const s = { id: servicios.length + 1, nombre, precio: null, desde: esSi(col(o, 'desde')), consultar: false, duracion: null, reservable: esSi(col(o, 'se_reserva', 'reservable', 'turno')), detalle: col(o, 'detalle', 'descripcion'), claves: listaDe(col(o, 'otras_palabras', 'palabras_clave', 'sinonimos')) };
      const celda = col(o, 'precio');
      if (/^(consultar|a consultar|a confirmar|consulta)$/.test(normalizar(celda))) s.consultar = true;
      else {
        const p = leerPrecio(celda);
        if (p.vacio) errores.push(`${donde}: el precio está vacío. Poné un número o la palabra «consultar».`);
        else if (p.error) errores.push(`${donde}: no entiendo el precio «${celda}». Escribilo sólo con números, por ejemplo 18000 o 18.000.`);
        else if (p.valor <= 0) errores.push(`${donde}: el precio es ${p.valor}. Si es gratis o depende, escribí «consultar».`);
        else if (p.valor < 100) errores.push(`${donde}: el precio es ${pesos(p.valor)}. ¿Faltan ceros?`);
        else if (p.valor > 100000000) errores.push(`${donde}: el precio es ${pesos(p.valor)}. ¿Sobran ceros?`);
        else {
          s.precio = p.valor;
          if (p.dudoso) avisos.push(`${donde}: leí «${celda}» como ${pesos(p.valor)}. Si no es eso, escribilo sin puntos ni comas.`);
        }
      }
      const dur = col(o, 'duracion_min', 'duracion', 'minutos');
      if (dur) {
        const d = Number(dur.replace(/[^\d.]/g, ''));
        if (!Number.isFinite(d) || d < 5 || d > 480) errores.push(`${donde}: la duración «${dur}» no sirve. Va en minutos, entre 5 y 480.`);
        else s.duracion = Math.round(d);
      }
      if (s.reservable && !s.duracion) errores.push(`${donde}: dice que se reserva pero no tiene duración en minutos.`);
      if (s.detalle.length > 300) avisos.push(`${donde}: el detalle es muy largo (${s.detalle.length} letras). Mejor menos de 300.`);
      servicios.push(s);
    }
    if (!servicios.length) errores.push('Servicios: no hay ningún servicio cargado.');
    const precios = servicios.filter((s) => s.precio).map((s) => s.precio).sort((a, b) => a - b);
    if (precios.length >= 4) {
      const mediana = precios[Math.floor(precios.length / 2)];
      for (const s of servicios) {
        if (s.precio && (s.precio > mediana * 30 || s.precio < mediana / 30)) avisos.push(`Servicios («${s.nombre}»): ${pesos(s.precio)} queda muy lejos del resto (lo normal acá ronda ${pesos(mediana)}). Revisalo.`);
      }
    }
  }

  // ── Horarios ──
  const horarios = Array.from({ length: 7 }, (_, d) => ({ dia: d, franjas: [], nota: '', cargado: false }));
  const hH = hoja('Horarios');
  if (!hH) errores.push('Falta la pestaña «Horarios».');
  else {
    for (const o of comoObjetos(hH)) {
      const nombreDia = normalizar(col(o, 'dia'));
      const d = DIAS.indexOf(nombreDia) >= 0 ? DIAS.indexOf(nombreDia) : DIAS.indexOf(nombreDia.replace(/s$/, ''));
      const donde = `Horarios, fila ${o._fila}${nombreDia ? ` (${nombreDia})` : ''}`;
      if (d < 0) { errores.push(`${donde}: no reconozco el día «${col(o, 'dia')}». Usá lunes, martes, miércoles, jueves, viernes, sábado o domingo.`); continue; }
      if (horarios[d].cargado) { errores.push(`${donde}: el día está repetido.`); continue; }
      horarios[d].cargado = true;
      horarios[d].nota = col(o, 'nota');
      const a1 = col(o, 'abre', 'abre_1'), c1 = col(o, 'cierra', 'cierra_1'), a2 = col(o, 'abre_2'), c2 = col(o, 'cierra_2');
      if (/^cerrado$/.test(normalizar(a1)) || /^cerrado$/.test(normalizar(c1))) continue;
      if (!a1 && !c1) { errores.push(`${donde}: está vacío. Poné el horario o escribí «cerrado».`); continue; }
      const pares = [[a1, c1, 'primer turno']];
      if (a2 || c2) pares.push([a2, c2, 'segundo turno']);
      let anterior = -1, mal = false;
      for (const [a, c, cual] of pares) {
        const ma = leerHora(a), mc = leerHora(c);
        if (ma === null || mc === null) { errores.push(`${donde}: no entiendo el horario del ${cual} («${a}» a «${c}»). Escribilo como 9:00 y 13:00.`); mal = true; break; }
        if (mc <= ma) { errores.push(`${donde}: en el ${cual} cierra (${horaLinda(mc)}) antes o a la misma hora que abre (${horaLinda(ma)}).`); mal = true; break; }
        if (ma < anterior) { errores.push(`${donde}: el segundo turno empieza (${horaLinda(ma)}) antes de que termine el primero (${horaLinda(anterior)}).`); mal = true; break; }
        if (ma < 300) avisos.push(`${donde}: abre a las ${horaLinda(ma)}. ¿Está bien tan temprano?`);
        if (mc - ma > 16 * 60) avisos.push(`${donde}: el ${cual} dura más de 16 horas. Revisalo.`);
        anterior = mc;
        horarios[d].franjas.push([ma, mc]);
      }
      if (mal) horarios[d].franjas = [];
    }
    const faltan = horarios.filter((h) => !h.cargado).map((h) => DIAS_LINDOS[h.dia]);
    if (faltan.length) errores.push(`Horarios: faltan estos días: ${faltan.join(', ')}. Si no abre, escribí «cerrado».`);
    else if (horarios.every((h) => !h.franjas.length) && !errores.some((e) => e.startsWith('Horarios'))) errores.push('Horarios: todos los días figuran cerrados.');
  }

  // ── Cierres (feriados, vacaciones) ──
  const cierres = [];
  for (const o of comoObjetos(hoja('Cierres') ?? [])) {
    const f = leerFechaCelda(col(o, 'fecha'), anio);
    if (!f) { errores.push(`Cierres, fila ${o._fila}: no entiendo la fecha «${col(o, 'fecha')}». Escribila como 25/12/${anio}.`); continue; }
    cierres.push({ fecha: f, motivo: col(o, 'motivo') });
  }

  // ── Preguntas frecuentes ──
  const preguntas = [];
  const vistasP = new Set();
  for (const o of comoObjetos(hoja('Preguntas') ?? [])) {
    const pregunta = col(o, 'pregunta'), respuesta = col(o, 'respuesta');
    const donde = `Preguntas, fila ${o._fila}`;
    if (!pregunta || !respuesta) { errores.push(`${donde}: tiene que tener pregunta y respuesta.`); continue; }
    const kp = normalizar(pregunta);
    if (vistasP.has(kp)) { errores.push(`${donde}: la pregunta «${pregunta}» está repetida.`); continue; }
    vistasP.add(kp);
    if (/\$\s?\d/.test(respuesta)) avisos.push(`${donde}: la respuesta trae un precio. Mejor cargalo en «Servicios», así no queda en dos lugares.`);
    if (respuesta.length > 700) avisos.push(`${donde}: la respuesta es muy larga para un chat (${respuesta.length} letras).`);
    preguntas.push({ id: preguntas.length + 1, pregunta, respuesta, claves: listaDe(col(o, 'otras_palabras', 'palabras_clave')) });
  }

  // ── Zonas (envíos, visitas a domicilio) ──
  const zonas = [];
  for (const o of comoObjetos(hoja('Zonas') ?? [])) {
    const nombre = col(o, 'zona', 'barrio');
    const donde = `Zonas, fila ${o._fila}${nombre ? ` («${nombre}»)` : ''}`;
    if (!nombre) { errores.push(`${donde}: falta el nombre de la zona.`); continue; }
    const z = { id: zonas.length + 1, nombre, costo: null, gratis: false, consultar: false, demora: col(o, 'demora'), nota: col(o, 'nota'), claves: listaDe(col(o, 'otras_palabras')) };
    const celda = col(o, 'costo', 'precio');
    const kc = normalizar(celda);
    if (/^(gratis|sin cargo|sin costo|bonificado)$/.test(kc)) z.gratis = true;
    else if (/^(consultar|a consultar|a confirmar)?$/.test(kc)) z.consultar = true;
    else {
      const p = leerPrecio(celda);
      if (p.error || !(p.valor > 0)) { errores.push(`${donde}: no entiendo el costo «${celda}». Poné un número, «gratis» o «consultar».`); continue; }
      z.costo = p.valor;
    }
    zonas.push(z);
  }

  // ── Medios de pago ──
  const pagos = [];
  for (const o of comoObjetos(hoja('Pagos') ?? [])) {
    if (esNo(col(o, 'activo'))) continue;
    const medio = col(o, 'medio');
    if (!medio) { errores.push(`Pagos, fila ${o._fila}: falta el medio de pago.`); continue; }
    pagos.push({ medio, detalle: col(o, 'detalle') });
  }
  if (hoja('Pagos') && !pagos.length) avisos.push('Pagos: no hay ningún medio de pago activo.');

  // ── Cosas que no deberían estar en la planilla ──
  for (const [nombre, filas] of Object.entries(hojas ?? {})) {
    for (const f of filas ?? []) for (const c of f ?? []) {
      if (/\b(?:\d[ -]?){16}\b/.test(String(c))) avisos.push(`${nombre}: hay un número de 16 cifras («${String(c).slice(0, 8)}…»). Si es una tarjeta, sacalo de la planilla.`);
    }
  }

  // palabras para encontrar cada cosa
  for (const s of servicios) s.busca = [...new Set([...palabras(s.nombre), ...s.claves.flatMap((c) => palabras(c))])];
  for (const p of preguntas) p.busca = [...new Set([...palabras(p.pregunta), ...p.claves.flatMap((c) => palabras(c))])];
  for (const z of zonas) z.busca = [...new Set([...palabras(z.nombre), ...z.claves.flatMap((c) => palabras(c))])];

  return { datos: { negocio, servicios, horarios, cierres, preguntas, zonas, pagos }, errores, avisos: [...new Set(avisos)] };
}
