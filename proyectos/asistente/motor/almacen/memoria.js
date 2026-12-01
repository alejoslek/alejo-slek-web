// Guardado en memoria: para el simulador y las pruebas. Se borra al cerrar el programa.
// Tiene las mismas funciones que el guardado de verdad (almacen/d1.js).

export function crearMemoria() {
  const estados = new Map(), vistos = new Map(), gasto = new Map(), cache = new Map();
  let registro = [];
  const cero = () => ({ usd: 0, entrada: 0, salida: 0, llamadas: 0 });
  return {
    async getEstado(clave) { return estados.has(clave) ? structuredClone(estados.get(clave)) : null; },
    async setEstado(clave, estado) { estados.set(clave, structuredClone(estado)); },
    async yaVisto(id, ts) { if (vistos.has(id)) return true; vistos.set(id, ts); return false; },
    async registrar(fila) { registro.push(structuredClone(fila)); },
    async borrarContacto(clave) { estados.delete(clave); registro = registro.filter((r) => `${r.canal}:${r.contacto}` !== clave); },
    async gastoMes(mes) { return { ...(gasto.get(mes) ?? cero()) }; },
    async sumarGasto(mes, d) {
      const g = gasto.get(mes) ?? cero();
      g.usd += d.usd ?? 0; g.entrada += d.entrada ?? 0; g.salida += d.salida ?? 0; g.llamadas += d.llamadas ?? 0;
      gasto.set(mes, g);
      return { ...g };
    },
    async cacheGet(k) { return cache.has(k) ? structuredClone(cache.get(k)) : null; },
    async cachePut(k, v, ts) { cache.set(k, { v: structuredClone(v), ts }); },
    async limpiar(ahoraMs, dias) {
      const corte = ahoraMs - dias * 86400000;
      const antes = registro.length;
      registro = registro.filter((r) => r.ts >= corte);
      for (const [id, ts] of vistos) if (ts < ahoraMs - 2 * 86400000) vistos.delete(id);
      return { registros_borrados: antes - registro.length };
    },
    verRegistro() { return structuredClone(registro); },
  };
}
