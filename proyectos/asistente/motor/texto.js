// Herramientas de texto, plata, fechas y horas. Sin dependencias.
// Todo lo de fechas usa la hora de Argentina (UTC-3, sin cambio de hora).

export const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
export const DIAS_LINDOS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const VACIAS = new Set(('a al algo ante con de del desde el en es esa ese eso esta este esto la las le les lo los me mi mis para por que se su sus te tu tus un una uno unas unos y o u e ya hay tiene tienen tengo quiero queria quisiera necesito hola buenas buen dia dias tardes noches como cual cuales cuando donde si no mas muy pero porfa favor gracias saber pregunta preguntar hacen hace hacer ustedes vos che ahi aca alla ser son esta estan estoy').split(' '));

/** minúsculas, sin tildes y sin signos raros */
export function normalizar(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9$:.,/\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function singular(p) {
  if (p.length > 6 && p.endsWith('ciones')) return p.slice(0, -2);
  if (p.length > 3 && p.endsWith('s')) return p.slice(0, -1);
  return p;
}

/** palabras con significado, en singular */
export function palabras(s, { conVacias = false } = {}) {
  return normalizar(s).replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((p) => p && (conVacias || (!VACIAS.has(p) && p.length > 1)))
    .map(singular);
}

function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const act = [i];
    for (let j = 1; j <= b.length; j++) {
      act[j] = Math.min(ant[j] + 1, act[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    ant = act;
  }
  return ant[b.length];
}

/** ¿dos palabras son la misma, perdonando un error de tipeo o una terminación? */
export function parecidas(a, b) {
  if (a === b) return true;
  const corta = Math.min(a.length, b.length);
  if (corta < 5) return false;
  let comun = 0;
  while (comun < corta && a[comun] === b[comun]) comun++;
  if (comun >= 6 || (comun >= 5 && comun >= corta - 1)) return true;
  const d = distancia(a, b);
  return d <= 1 || (corta >= 8 && d <= 2);
}

/** cuántas palabras de `buscadas` aparecen en `mensaje` (listas de palabras) */
export function coincidencias(buscadas, mensaje) {
  let n = 0;
  for (const b of buscadas) if (mensaje.some((m) => parecidas(b, m))) n++;
  return n;
}

/**
 * Busca en una lista (servicios, preguntas, zonas) lo que mejor coincide con el mensaje.
 * Cada item tiene `busca` (sus palabras). Devuelve los mejores; si hay empate, varios.
 */
export function mejores(items, msj, { minimo = 1 } = {}) {
  const puntos = items.map((it) => {
    const n = coincidencias(it.busca, msj);
    return { it, n, parte: it.busca.length ? n / it.busca.length : 0 };
  }).filter((p) => p.n >= minimo);
  if (!puntos.length) return [];
  const maxN = Math.max(...puntos.map((p) => p.n));
  const tope = puntos.filter((p) => p.n === maxN);
  const maxParte = Math.max(...tope.map((p) => p.parte));
  // si una opción queda completa ("vacuna antirrábica") gana sola; si no, van todas las empatadas
  const completas = tope.filter((p) => p.parte === 1);
  return (completas.length ? completas : tope.filter((p) => p.parte >= maxParte - 0.34)).map((p) => p.it);
}

// ───────────── plata ─────────────

export function pesos(n) {
  const entero = Math.round(n);
  return '$' + String(entero).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Lee un precio escrito a la argentina. Devuelve {valor} o {error} o {dudoso:true, valor}. */
export function leerPrecio(celda) {
  const t = String(celda ?? '').trim().replace(/\s/g, '').replace(/^\$/, '').replace(/^ars/i, '');
  if (!t) return { vacio: true };
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) return { valor: Number(t.replace(/\./g, '').replace(',', '.')) };
  if (/^\d+(,\d{1,2})?$/.test(t)) return { valor: Number(t.replace(',', '.')) };
  if (/^\d+\.\d{1,2}$/.test(t)) return { valor: Number(t), dudoso: true };
  if (/^\d{1,3}(,\d{3})+$/.test(t)) return { valor: Number(t.replace(/,/g, '')), dudoso: true };
  return { error: true };
}

// ───────────── horas y fechas ─────────────

/** "9", "9:30", "20.30", "9 hs" → minutos desde las 0:00 (o null) */
export function leerHora(celda) {
  const t = String(celda ?? '').trim().toLowerCase().replace(/\s*(hs|h|horas)\.?$/, '');
  const m = t.match(/^(\d{1,2})(?:[:.](\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] ?? 0);
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

export function horaLinda(min) {
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** Un instante → fecha, minutos y día de la semana en Argentina */
export function partesAR(instante) {
  const d = new Date(new Date(instante).getTime() - 3 * 3600 * 1000);
  return { iso: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() };
}

export function aInstante(iso, min = 0) {
  return new Date(Date.parse(iso + 'T00:00:00Z') + (min + 180) * 60000);
}

export function sumarDias(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function diaSemana(iso) {
  return new Date(iso + 'T12:00:00Z').getUTCDay();
}

export function fechaValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso ?? '')) return false;
  const d = new Date(iso + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** "sábado 14/11" */
export function fechaLinda(iso) {
  const [, m, d] = iso.split('-');
  return `${DIAS_LINDOS[diaSemana(iso)]} ${Number(d)}/${Number(m)}`;
}

/** "25/12/2026" o "25/12" → "2026-12-25" */
export function leerFechaCelda(celda, anioPorDefecto) {
  const m = String(celda ?? '').trim().match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (!m) {
    const t = String(celda ?? '').trim();
    return fechaValida(t) ? t : null;
  }
  let anio = m[3] ? Number(m[3]) : anioPorDefecto;
  if (anio < 100) anio += 2000;
  const iso = `${anio}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
  return fechaValida(iso) ? iso : null;
}

/** Busca un día en lo que escribió la persona. `n` es texto ya normalizado. */
export function fechaEnTexto(n, hoyISO) {
  if (/\bpasado manana\b/.test(n)) return sumarDias(hoyISO, 2);
  if (/\bhoy\b/.test(n)) return hoyISO;

  let m = n.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (!m) {
    const mm = n.match(new RegExp(`\\b(\\d{1,2}) de (${MESES.join('|')}|setiembre)\\b`));
    if (mm) m = [null, mm[1], String((mm[2] === 'setiembre' ? 8 : MESES.indexOf(mm[2])) + 1), null];
  }
  if (m) {
    const anioHoy = Number(hoyISO.slice(0, 4));
    let anio = m[3] ? Number(m[3]) : anioHoy;
    if (anio < 100) anio += 2000;
    let iso = `${anio}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
    if (!fechaValida(iso)) return null;
    if (!m[3] && iso < hoyISO) iso = `${anioHoy + 1}${iso.slice(4)}`;
    return iso;
  }

  const dia = n.match(/\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/);
  if (dia) {
    const quiere = DIAS.indexOf(dia[1]);
    let salto = (quiere - diaSemana(hoyISO) + 7) % 7;
    if (salto === 0 && /\b(que viene|proximo|siguiente)\b/.test(n)) salto = 7;
    return sumarDias(hoyISO, salto);
  }

  // "mañana" como día, no como "a la mañana"
  if (/(?<!\b(?:a|por|de|en) la )(?<!\bde )(?<!\bla )(?<!\besta )\bmanana\b/.test(n)) return sumarDias(hoyISO, 1);

  const num = n.match(/\b(?:el|dia) (\d{1,2})\b(?! ?(?:hs|h\b|horas|y media|y cuarto|[:.]\d))/);
  if (num) {
    const d = Number(num[1]);
    if (d >= 1 && d <= 31) {
      for (let i = 0; i < 62; i++) {
        const iso = sumarDias(hoyISO, i);
        if (Number(iso.slice(8)) === d) return iso;
      }
    }
  }
  return null;
}

/** Busca una hora o una franja en lo que escribió la persona. Devuelve {min} o {franja} o null. */
export function horaEnTexto(n) {
  let h = null, mi = 0;
  let m = n.match(/\b(\d{1,2})[:.](\d{2})\b(?![./]\d)/);
  if (m && Number(m[1]) <= 23 && Number(m[2]) <= 59) { h = Number(m[1]); mi = Number(m[2]); }
  if (h === null) {
    m = n.match(/\ba las? (\d{1,2})\b/) || n.match(/\b(\d{1,2}) ?(?:hs|h|horas)\b/) || n.match(/\b(\d{1,2}) y (?:media|cuarto)\b/) || n.match(/\b(\d{1,2}) de la (?:manana|tarde|noche)\b/);
    if (m && Number(m[1]) <= 23) {
      h = Number(m[1]);
      if (new RegExp(`\\b${h} y media\\b`).test(n)) mi = 30;
      else if (new RegExp(`\\b${h} y cuarto\\b`).test(n)) mi = 15;
    }
  }
  if (h !== null) {
    if (/\b(de la tarde|de la noche|pm|p\.m)\b/.test(n) && h < 12) h += 12;
    else if (!/\b(de la manana|am|a\.m)\b/.test(n) && h >= 1 && h <= 7) h += 12;
    return { min: h * 60 + mi };
  }
  if (/\b(a la manana|por la manana|de manana|a la maniana|temprano|a primera hora)\b/.test(n)) return { franja: 'manana' };
  if (/\b(a la tarde|por la tarde|de tarde|a la tardecita|siesta|a la noche|tarde)\b/.test(n)) return { franja: 'tarde' };
  return null;
}

/** Nombre de pila si la persona lo dice ("soy Nico", "a nombre de Ana Paz") */
export function nombreEnTexto(texto) {
  const m = String(texto).match(/(?:\bsoy|\bme llamo|\ba nombre de|\bmi nombre es|\bnombre:?)\s+([A-Za-zÁÉÍÓÚÑáéíóúñ]{2,20}(?:\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]{1,20})?)/i);
  return m ? limpiarNombre(m[1]) : null;
}

export function limpiarNombre(t) {
  const limpio = String(t ?? '').replace(/[^A-Za-zÁÉÍÓÚÑÜáéíóúñü' -]/g, ' ').replace(/\s+/g, ' ').trim();
  if (limpio.length < 2 || limpio.length > 40 || limpio.split(' ').length > 4) return null;
  return limpio.split(' ').map((p) => p[0].toUpperCase() + p.slice(1)).join(' ');
}

export function recortar(t, max) {
  const s = String(t ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
