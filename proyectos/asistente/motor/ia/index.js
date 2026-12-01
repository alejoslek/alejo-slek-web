// Versión para el celular: sólo la IA de práctica (reglas, gratis, sin conexión a nada).
import { crearPractica } from './practica.js';

export async function crearIA() { return crearPractica(); }

/** Cuánto costó una llamada, en dólares, con los precios que están en el config (por millón de tokens). */
export function costoUSD(configIA = {}, uso = {}) {
  const pe = Number(configIA.precio_entrada_usd_millon ?? 0), ps = Number(configIA.precio_salida_usd_millon ?? 0);
  return ((uso.entrada ?? 0) * pe + (uso.salida ?? 0) * ps) / 1_000_000;
}

export const mesDe = (iso) => iso.slice(0, 7);

/** 'ok' | 'aviso' (pasó el 80 %) | 'cortado' (llegó al tope: el asistente baja a menú sin IA) */
export function estadoDelTope(gastadoUSD, topeUSD) {
  if (!(topeUSD > 0)) return 'ok';
  if (gastadoUSD >= topeUSD) return 'cortado';
  if (gastadoUSD >= topeUSD * 0.8) return 'aviso';
  return 'ok';
}
