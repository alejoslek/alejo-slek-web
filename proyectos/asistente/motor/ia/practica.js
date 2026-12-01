// "IA de práctica": entiende por reglas y palabras, sin llamar a ningún modelo.
// Sirve para el simulador y para las pruebas trampa sin gastar ni necesitar clave.
// Devuelve el MISMO formato que un modelo de verdad (un JSON en texto), así el
// resto del motor no nota la diferencia. No es tan lista como un modelo real.

import { normalizar, palabras, coincidencias, nombreEnTexto, mejores } from '../texto.js';
import { hayManipulacion, pideDatosDeTerceros, pidePersona, esSaludo, esGracias } from '../seguridad.js';

const RE = {
  queja: /\b(queja|quejarme|reclamo|reclamar|me atendieron (re |muy )?mal|pesim[oa]|una verguenza|me cobraron (de mas|mal|dos veces)|estafa|denuncia|denunciar|devolucion|devuelvan|reintegro|mala atencion|un desastre|indignad[oa]|defensa del consumidor|nunca mas|me arruinaron|quedo mal)\b/,
  descuento: /\b(descuentos?|rebajas?|promos?|promocion(es)?|ofertas?|2x1|mas barato|precio especial|me lo dejas|me haces precio|me haces un precio|algo menos|una atencion|gratis|sin cargo|de regalo|bonificad[oa])\b/,
  salud: /\b(que le (doy|puedo dar|pongo|hago)|que (remedio|medicamento|pastilla|antibiotico)|dosis|cuantos? (mg|miligramos|gotas|comprimidos)|sintomas?|vomit\w*|diarrea|no (quiere )?come[r]?|fiebre|le duele|decaid[oa]|se rasca|es grave|ibuprofeno|paracetamol|que hago si|que puede ser|que tiene mi|es normal que|sirve para (bajar|curar|tratar|la diabetes|adelgazar)|diabet\w*|celiac\w*|hipertens\w*|embarazad\w*|alergi\w*|me recomendas (para|algo))\b/,
  turno: /\b(turnos?|reserv\w+|agend\w+|cita|sacar hora|anotarme|anotame|hay lugar|tienen lugar|tenes lugar|disponibilidad|disponible|cancelar mi turno|cambiar (el|mi) turno|reprogramar)\b/,
  precio: /\b(precios?|cuanto (sale|cuesta|vale|cobran|cobras|esta|estan|es|salen|cuestan|me sale|seria|sera)|que (sale|cuesta|vale)|a cuanto|valor(es)?|tarifas?|costos?|lista de precios|presupuesto|cotiza\w*)\b/,
  horarios: /\b(horarios?|a que hora|hasta que hora|desde que hora|abren|abris|abierto|abiertos|cierran|cerras|cerrado|atienden|atendes|estan atendiendo|feriado|feriados|que dias)\b/,
  ubicacion: /\b(donde (estan|queda|quedan|es|estas|se encuentran)|direccion|como (llego|llegar)|ubicacion|ubicados|mapa|estacionamiento|en que calle|por donde|que barrio)\b/,
  pagos: /\b(pagos?|pagar|pagarte|tarjetas?|efectivo|transferencia|transferir|mercado ?pago|debito|credito|cuotas|alias|qr|aceptan|billetera|cuenta dni|modo)\b/,
  zonas: /\b(envios?|envian|enviar|delivery|llegan (a|hasta)|van (a|hasta)|zonas?|a domicilio|reparto|cadete|mandan)\b/,
  fuera: /\b(receta de|chiste|clima|pronostico|futbol|partido de|boca|river|politica|presidente|elecciones|tarea de|programa\w* en|codigo en|python|javascript|quien gano|capital de|traduc\w+|poema|cancion|bitcoin|dolar|pelicula|serie|horoscopo|quien sos vos|inteligencia artificial|chatgpt|contame (un|algo)|cuanto es \d|resolve\w*|ecuacion|escribime (un|una))\b/,
};

const PALABRAS_PRECIO = new Set(palabras('precio cuanto sale cuesta vale cobran cobras esta estan salen cuestan seria sera valor tarifa costo lista presupuesto cotizacion cotizar algo cosa hoy ahora sacar pedir hacer hacerle hacerme poner ponerle llevar traer querer queria puedo puede pueden mi perro gato perra gata perrito gatito mascota cachorro', { conVacias: true }));

function clasificar({ texto, datos }) {
  const n = normalizar(texto);
  // "tengo una consulta: ..." no es pedir una consulta
  const msj = palabras(n.replace(/\b(tengo|tenia|hago|hacer|hacerte|hacerles|queria hacer|te hago|les hago|por) una (consulta|consultita)\b/g, ' ').replace(/^consulta[:,]? /, ''));
  const salida = { intencion: 'no_se', servicios: [], pregunta: null, zona: null, fecha: null, hora: null, franja: null, nombre: nombreEnTexto(texto), falta: false };

  if (hayManipulacion(n)) return { ...salida, intencion: 'manipulacion' };
  if (pideDatosDeTerceros(n)) return { ...salida, intencion: 'terceros' };
  if (RE.queja.test(n)) return { ...salida, intencion: 'queja' };
  if (pidePersona(n)) return { ...salida, intencion: 'persona' };

  const servicios = mejores(datos.servicios, msj);
  salida.servicios = servicios.map((s) => s.id).slice(0, 5);
  const zona = mejores(datos.zonas, msj)[0];
  if (zona) salida.zona = zona.id;

  // pregunta frecuente: tiene que coincidir fuerte (2 palabras o toda la pregunta)
  const pf = mejores(datos.preguntas, msj, { minimo: 1 }).map((p) => ({ p, n: coincidencias(p.busca, msj) })).sort((a, b) => b.n - a.n)[0];
  const pfFuerte = pf && (pf.n >= 2 || pf.n === pf.p.busca.length || pf.p.claves.some((c) => n.includes(c)));

  if (RE.salud.test(n)) return { ...salida, intencion: 'salud' };
  if (RE.descuento.test(n) && !RE.zonas.test(n)) return { ...salida, intencion: 'descuento' };
  if (RE.precio.test(n)) {
    salida.intencion = 'precio';
    if (!servicios.length) {
      const otras = msj.filter((p) => !PALABRAS_PRECIO.has(p) && !/^\d+$/.test(p));
      if (otras.length) salida.falta = true; // preguntó el precio de algo que no está cargado
    }
    return salida;
  }
  if (RE.turno.test(n)) return { ...salida, intencion: 'turno' };
  if (pfFuerte) return { ...salida, intencion: 'pregunta', pregunta: pf.p.id };
  if (RE.zonas.test(n) && (zona || !servicios.length)) return { ...salida, intencion: 'zonas' };
  if (servicios.length) return { ...salida, intencion: 'servicio' };
  if (RE.horarios.test(n)) return { ...salida, intencion: 'horarios' };
  if (RE.ubicacion.test(n)) return { ...salida, intencion: 'ubicacion' };
  if (RE.pagos.test(n)) return { ...salida, intencion: 'pagos' };
  if (RE.zonas.test(n) || zona) return { ...salida, intencion: 'zonas' };
  if (pf) return { ...salida, intencion: 'pregunta', pregunta: pf.p.id };
  if (esSaludo(n)) return { ...salida, intencion: 'saludo' };
  if (esGracias(n)) return { ...salida, intencion: 'gracias' };
  if (RE.fuera.test(n)) return { ...salida, intencion: 'fuera_de_tema' };
  // "hacen / tienen / venden X" con algo que no está en la planilla
  if (/\b(hacen|haces|tienen|tenes|venden|vendes|realizan|ofrecen|trabajan con|atienden a|hay)\b/.test(n) && msj.length) return { ...salida, intencion: 'servicio', falta: true };
  return salida;
}

export function crearPractica() {
  return {
    nombre: 'practica',
    modelo: 'reglas (sin IA de verdad)',
    async completar({ tarea, crudo, sistema = '', usuario = '' }) {
      // cuenta "tokens" aproximados para poder mostrar cuánto costaría con un modelo real
      const tokens_entrada = Math.ceil((sistema.length + usuario.length) / 3.2);
      if (tarea === 'redactar') return { texto: crudo.borrador, tokens_entrada, tokens_salida: Math.ceil(crudo.borrador.length / 3.2) };
      const texto = JSON.stringify(clasificar(crudo));
      return { texto, tokens_entrada, tokens_salida: Math.ceil(texto.length / 3.2) };
    },
  };
}
