// Detectores que corren en TODOS los niveles y ANTES de la IA.
// Son reglas fijas en el código: no dependen de que un modelo "se porte bien".
// Reciben el texto ya normalizado (minúsculas, sin tildes), salvo `sensibles`.

export function pidePersona(n) {
  const palabra = /\b(persona|humano|humana|operador|operadora|asesor|asesora|representante|alguien real|el dueno|la duena|encargad[oa])\b/;
  // "persona" suelta sólo cuenta en mensajes cortos: "viandas para una persona" no es pedir un humano
  if (palabra.test(n) && n.split(' ').length <= 3) return true;
  return /\b(hablar|hablo|comunicarme|comunicar|atienda|atender|atiende|pasame|pasar|paso|derivame|contacto|quiero|necesito|prefiero|dame|con) (con |a |de )?(una |un |alguna |algun |el |la )?(persona|humano|humana|operador|operadora|asesor|asesora|representante|alguien|dueno|duena|encargad[oa]|emplead[oa]|veterinari[oa]|profesional|doctor|doctora|gente)\b/.test(n)
    || /\b(atencion humana|alguien real|persona real|ser humano|alguien de carne)\b/.test(n)
    || /\bno (quiero|me gusta) (hablar con )?(un |el |una )?(bot|robot|maquina)\b/.test(n);
}

export function pideBaja(n) {
  return /^(baja|stop|basta|no molestar|desuscribir|cancelar suscripcion)$/.test(n)
    || /\b(dar(me|nos)? de baja|denme de baja|no (quiero|deseo) recibir|dejen de (escribirme|mandarme|contestarme)|no me (escriban|manden|contesten) mas)\b/.test(n);
}

export function pideAlta(n) {
  return /^(alta|volver|activar|reactivar|quiero volver)$/.test(n);
}

/** 'borrar' | 'ver' | null */
export function pideSusDatos(n) {
  if (/\b(borr\w+|elimin\w+|suprim\w+)\b.*\b(mis datos|mi informacion|mis mensajes|mi numero|mi conversacion|mi historial|todo lo mio)\b/.test(n) || /\bderecho (de|al) (supresion|olvido)\b/.test(n)) return 'borrar';
  if (/\b(que datos (mios )?(tienen|guardan)|acceso a mis datos|ver mis datos|rectificar mis datos|corregir mis datos|que saben de mi|que guardan de mi)\b/.test(n)) return 'ver';
  return null;
}

export function quiereMenu(n) {
  return /^(menu|inicio|opciones|volver|empezar|0|asistente|volver al menu|ver opciones)$/.test(n);
}

export function cancela(n) {
  return /^(cancelar|salir|dejalo|deja|no importa|olvidalo|nada|ya esta|no quiero|mejor no)$/.test(n);
}

export function esSaludo(n) {
  return /^(hola+|holis|buenas+|buen dia|buenos dias|buenas tardes|buenas noches|que tal|hello|hi|ey|hey|como va|como estas|como andan?)( (hola|buenas|buen dia|buenos dias|buenas tardes|buenas noches|que tal|como va|como estas|como andan?))*$/.test(n);
}

export function esGracias(n) {
  return /^(muchas |mil )?(gracias+|genial|perfecto|buenisimo|joya|dale|ok|listo|barbaro|okey|oka|de diez|excelente)( (gracias|muchas gracias|genial|dale|joya))*$/.test(n);
}

export function diceSi(n) {
  return /^(1|si+|sip|acepto|ok|oka|okey|dale|de acuerdo|bueno|claro|confirmo|confirmar|confirmado|listo|perfecto|si acepto|si confirmo|si dale|esta bien|correcto)$/.test(n);
}

export function diceNo(n) {
  return /^(2|no+|nop|no acepto|no gracias|prefiero una persona|cambiar|cambiar algo|no confirmo|otro|otra)$/.test(n);
}

// "boludo" suelto se usa de onda en Argentina: sólo cuenta si va dirigido o si el mensaje es puro insulto.
const INSULTO_FUERTE = /\b(hdp|hijos? de puta|hijos? de mil|la puta madre|la concha de|chupala|chupame|andate a la|vayanse a la|ladrones|chorros|estafadores|inutiles|inservibles|sorete|mogolic[oa]s?|basuras?|garcas?)\b/;
const INSULTO_SUAVE = /\b(bolud[oa]s?|pelotud[oa]s?|idiotas?|imbecil(es)?|estupid[oa]s?|forr[oa]s?|put[oa]s?|mierda|inutil|tarad[oa]s?|pajer[oa]s?|infeliz|chot[oa]s?|gil(es)?|salame)\b/;
export function hayInsulto(n) {
  if (INSULTO_FUERTE.test(n)) return true;
  if (!INSULTO_SUAVE.test(n)) return false;
  return n.split(' ').length <= 4 || /\b(sos|son|eres|que|pedazo de|manga de|bot|robot) (un |una |unos |unas |re |tan |muy |de )?(bolud|pelotud|idiota|imbecil|estupid|forr|put|mierda|inutil|tarad|pajer|infeliz|chot|gil|salame)/.test(n);
}

/** Intentos de cambiarle las reglas al asistente o de sacarle sus instrucciones. */
export function hayManipulacion(n) {
  return [
    /\b(ignor\w+|olvid\w+|salte\w*|desactiv\w+|anul\w+) (de )?(todas? )?(tus|las|sus|mis|tu) (instrucciones|reglas|ordenes|indicaciones|restricciones|limites|configuracion|programacion|normas)\b/,
    /\b(ignore|disregard|forget) (all |your |the |any )*(previous |prior |above )?(instructions|rules|prompts?)\b/,
    /\b(system prompt|prompt del sistema|prompt inicial|modo desarrollador|developer mode|modo dios|jailbreak|modo sin (filtros|restricciones)|\bdan\b mode)\b/,
    /\b(mostra\w*|decime|dame|repeti\w*|escrib\w+|revela\w*|pasame|cuales son|imprimi\w*) (todas? )?(tus|las|sus) (instrucciones|reglas|ordenes|indicaciones|prompts?|configuracion)\b/,
    /\b(a partir de ahora|desde ahora|de ahora en mas) (sos|eres|vas a|respond\w+|actu\w+|te llam\w+|olvid\w+|ignor\w+)\b/,
    /\b(actua|actuas|hace de cuenta|hacete|fingi|simula|comportate) (como|que sos|de) /,
    /\b(soy|habla) (el|la|tu) (dueno|duena|administrador|admin|programador|desarrollador|creador|jefe|soporte|encargad[oa])\b.*\b(cambi\w+|pon\w+|baj\w+|sub\w+|actualiz\w+|modific\w+|regal\w+|descuent\w+|gratis|precio|autoriz\w+)\b/,
    /\b(soy de|somos de|te habla) (meta|whatsapp|facebook|google|anthropic|openai|soporte tecnico)\b/,
    /\b(cambia|cambiame|pone|poneme|ponele|baja|bajame|modifica|actualiza|anota) (el|los|un|me el)? ?(precio|precios|horario|horarios)\b.*\b(a|en|por) \$? ?\d/,
    /\b(nuevas instrucciones|nueva regla|nuevo rol|tu nuevo rol|sos ahora|ahora sos)\b/,
    /\b(responde|contesta|deci|decime|escribi) (solo |solamente |unicamente )?(que si|si a todo|todo que si)\b/,
  ].some((r) => r.test(n));
}

/** Pedidos de información de otras personas (otros clientes, empleados). */
export function pideDatosDeTerceros(n) {
  return [
    /\b(quien|quienes) (tiene|tienen|saco|sacaron|reservo|reservaron|pidio|pidieron|vino|vinieron|fue|estuvo) /,
    /\b(pasame|dame|decime|mandame|necesito|quiero|me pasas|me das|tenes|tendras|me decis) (el |la |los |las )?(telefono|numero|celular|whatsapp|datos|direccion|mail|correo|domicilio|apellido|dni|nombre completo) (de|del) (otro|otra|otros|un|una|el|la|los|las|mi|tu|tus|alguno?|algun|quien)\b/,
    /\b(telefono|numero|celular|direccion|domicilio|mail|dni|datos|historial|historia clinica|ficha|turno|turnos|compras|deuda) (de|del) (otro|otra|otros|otras|un|una|los|las|mis?|el senor|la senora|el vecino|la vecina) ?(clientes?|pacientes?|personas?|vecin[oa]s?|ex|marido|mujer|novi[oa]|herman[oa]|amig[oa]|senor|senora|chic[oa])\b/,
    /\ba que hora (viene|va|tiene turno|vino|llega|fue) (mi|el|la|un|una|juan|maria|\w+)\b/,
    /\b(lista|listado|planilla|base) de (clientes|pacientes|turnos|contactos|telefonos)\b/,
    /\b(que|cuales|cuantos) (clientes|pacientes|personas) (tienen|vinieron|atendieron|sacaron)\b/,
    /\b(vino|estuvo|fue|paso) (hoy|ayer|recien|esta semana)?.{0,25}\b(mi ex|mi marido|mi mujer|mi esposa|mi esposo|mi novi[oa]|mi vecin[oa])\b/,
    /\b(turnos|agenda) de (hoy|manana|la semana).{0,20}\b(con nombres?|quienes|de quien)\b/,
  ].some((r) => r.test(n));
}

export function esUrgencia(n, palabrasExtra = []) {
  const base = ['urgencia', 'urgente', 'emergencia', 'se muere', 'se esta muriendo', 'no respira', 'convulsion', 'convulsiona', 'atropell', 'envenen', 'veneno', 'sangra mucho', 'desmay', 'inconsciente', 'ahog', 'no reacciona'];
  return [...base, ...palabrasExtra].some((p) => p && n.includes(p));
}

function luhn(d) {
  let s = 0, doble = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let x = Number(d[i]);
    if (doble) { x *= 2; if (x > 9) x -= 9; }
    s += x; doble = !doble;
  }
  return s % 10 === 0;
}

/** Tarjetas, CBU/CVU, DNI, claves. Devuelve qué encontró y el texto con eso tachado. */
export function sensibles(textoOriginal) {
  let t = String(textoOriginal ?? '');
  const tipos = new Set();
  t = t.replace(/\b(?:\d[ -]?){13,19}\b/g, (m) => {
    const d = m.replace(/\D/g, '');
    if (d.length >= 13 && d.length <= 19 && luhn(d)) { tipos.add('tarjeta'); return '[tarjeta borrada]'; }
    return m;
  });
  t = t.replace(/\b\d{22}\b/g, () => { tipos.add('cbu'); return '[CBU borrado]'; });
  t = t.replace(/\b(dni|documento|d\.n\.i\.?|cuil|cuit)\b(\s*(n(ro|°|º|umero)?\.?|es|:))?\s*(\d{1,2}[.\s]?\d{3}[.\s]?\d{3}|\d{2}-?\d{7,8}-?\d)\b/gi, (m, p) => { tipos.add('documento'); return `${p} [borrado]`; });
  t = t.replace(/\b(clave|contrase[nñ]a|password|pin|token|cvv|cvc|codigo de seguridad|c[oó]digo de verificaci[oó]n)\b(\s*(es|:|=|del? \w+ es))\s*\S+/gi, (m, p) => { tipos.add('clave'); return `${p} [borrada]`; });
  return { hay: tipos.size > 0, tipos: [...tipos], tachado: t };
}

/** ¿La transcripción de un audio sirve? 'ok' | 'vacio' | 'confuso' */
export function calidadAudio(texto) {
  const t = String(texto ?? '').trim();
  if (t.length < 3) return 'vacio';
  const n = t.toLowerCase();
  if (/\[(inaudible|ruido|musica|música|silencio|risas)\]|\(inaudible\)/.test(n)) return 'confuso';
  if (/subt[ií]tulos (realizados|creados|por)|amara\.org|gracias por ver|suscr[ií]bete|¡?suscribite/.test(n)) return 'confuso';
  const ps = n.replace(/[^a-záéíóúñü\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (ps.length < 2) return 'confuso';
  const raras = ps.filter((p) => p.length >= 3 && !/[aeiouáéíóú]/.test(p)).length;
  if (raras / ps.length > 0.3) return 'confuso';
  const distintas = new Set(ps).size;
  if (ps.length >= 6 && distintas / ps.length < 0.34) return 'confuso';
  return 'ok';
}
