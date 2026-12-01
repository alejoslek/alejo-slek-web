// Agenda de mentira para el simulador y las pruebas: algunos horarios ya vienen
// ocupados, y los turnos que se sacan quedan anotados mientras el programa esté abierto.
// Igual que la agenda de verdad, sólo dice "ocupado de tal a tal hora": nunca de quién.

import { sumarDias, diaSemana } from './texto.js';

export function crearAgendaPractica({ falla = false } = {}) {
  const reservas = [];
  return {
    reservas,
    async ocupados(desde, hasta) {
      if (falla) throw new Error('agenda caída (simulado)');
      const lista = [];
      for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
        const d = diaSemana(f);
        if (d >= 1 && d <= 5) { lista.push({ fecha: f, inicio: 600, fin: 630 }, { fecha: f, inicio: 1020, fin: 1080 }); }
        if (d === 6) lista.push({ fecha: f, inicio: 540, fin: 600 });
      }
      return [...lista, ...reservas.map((r) => ({ fecha: r.fecha, inicio: r.inicio, fin: r.inicio + r.duracion }))];
    },
    async reservar(t) {
      if (falla) throw new Error('agenda caída (simulado)');
      if (reservas.some((r) => r.fecha === t.fecha && t.inicio < r.inicio + r.duracion && t.inicio + t.duracion > r.inicio)) return { ok: false, motivo: 'ocupado' };
      reservas.push({ ...t });
      return { ok: true, id: `practica-${reservas.length}` };
    },
  };
}
