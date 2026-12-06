// COPIA de app/fase0/derivar.mjs (la hace build.mjs) — no editar aquí
// Calcula la fila «Nighttime» de una fecha D a partir de la lista de eventos.
// Sin dependencias: el mismo código servirá en la app (PWA) y en Apps Script.
//
// Evento: { id, tipo, t } (punto) o { id, tipo, ini, fin } (tramo). Horas en ISO local 'AAAA-MM-DDTHH:MM[:SS]'.
// tipos: despertar, a_la_cuna, llanto, dormido, siesta, despertar_noche (ayuda: true/false opcional), toma
// Ficha de noche (opcional): fichas[D] = { noche_mala, notas, latencia_min, llanto_min }

const N1 = '2026-09-07';                 // primera noche del Excel
const TOMA_TRAS_DESPERTAR_S = 5 * 60;    // un despertar seguido de toma en ≤5 min cuenta como toma

// --- Hora de España peninsular (Europe/Madrid) ---
// Las horas se guardan como hora local de reloj, sin zona. Para que las duraciones sean reales en las
// noches del cambio de hora, se pasan a segundos UTC: invierno UTC+1; verano UTC+2 desde el último
// domingo de marzo (02:00→03:00) hasta el último domingo de octubre (03:00→02:00).
const ultimoDomingo = (y, mes) => { const d = new Date(Date.UTC(y, mes + 1, 0)); return Date.UTC(y, mes, d.getUTCDate() - d.getUTCDay()) / 1000; };
const naive = (s) => Date.parse(s + (s.length === 16 ? ':00' : '') + 'Z') / 1000; // hora de reloj leída como UTC
// Horas de reloj (en segundos «naive») en que empieza el verano y en que se repite la hora en octubre
const cambios = (y) => ({ marzo: ultimoDomingo(y, 2) + 2 * 3600, octubre: ultimoDomingo(y, 9) + 2 * 3600 });
// segunda = true: en la hora que se repite en octubre (02:00–02:59), tomar la segunda vez (ya en invierno)
function tsReal(s, segunda = false) {
  const L = naive(s);
  const { marzo, octubre } = cambios(new Date(L * 1000).getUTCFullYear());
  let verano = L >= marzo + 3600 && L < octubre + 3600;      // la hora que no existe en marzo cuenta como invierno
  if (segunda && L >= octubre && L < octubre + 3600) verano = false;
  return L - (verano ? 2 : 1) * 3600;
}
// Hora de reloj de un instante UTC (para escribir HH:MM)
function relojDe(sec) {
  const y = new Date(sec * 1000).getUTCFullYear();
  const { marzo, octubre } = cambios(y);
  const verano = sec >= marzo - 3600 && sec < octubre - 3600; // 01:00 UTC en ambos cambios
  return sec + (verano ? 2 : 1) * 3600;
}
const ts = (s) => tsReal(s);
// Fin de un tramo: si cae en la hora repetida de octubre y así quedaría antes del inicio, es la segunda vez
const tsFin = (f, i) => { const a = tsReal(f); return a < tsReal(i) ? tsReal(f, true) : a; };
// ¿El fin es posterior (o igual) al inicio en tiempo real? Lo usan la app y el servidor al validar.
export const finValido = (i, f) => tsFin(f, i) >= tsReal(i);
const dia = (s) => s.slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const hhmm = (sec) => (sec == null ? null : new Date(relojDe(sec) * 1000).toISOString().slice(11, 16));
const mins = (sec) => (sec == null || !Number.isFinite(sec) ? null : Math.round(sec / 60));
const ini = (e) => ts(e.ini ?? e.t);
const fin = (e) => (e.fin ? tsFin(e.fin, e.ini ?? e.t) : ts(e.t ?? e.ini));
// Pausa dentro de un tramo; si no tiene fin, dura hasta el final del tramo. Nunca cuenta fuera del tramo.
const pausa = (e, p) => {
  if (!p || !p.ini) return 0;
  const b = Math.min(p.fin ? tsFin(p.fin, p.ini) : fin(e), fin(e));
  return Math.max(0, b - Math.max(ts(p.ini), ini(e)));
};
const dur = (e) => Math.max(0, fin(e) - ini(e) - (e.pausas || []).reduce((a, p) => a + pausa(e, p), 0));
// Junta los tramos que se solapan (p. ej. el mismo despertar apuntado por papá y por mamá) y los recorta
// a [a, b]: así el tiempo no se cuenta dos veces ni fuera de la noche. Devuelve [[ini, fin], …] ordenados.
const unir = (tramos, a, b) => {
  const out = [];
  for (const e of [...tramos].sort((x, y) => ini(x) - ini(y))) {
    const i = Math.max(a, ini(e)), f = Math.min(b, Math.max(ini(e), fin(e)));
    if (f < i) continue;
    const u = out[out.length - 1];
    if (u && i <= u[1]) u[1] = Math.max(u[1], f); else out.push([i, f]);
  }
  return out;
};

// Fin de la noche que empieza en D: el primer 'despertar' posterior a dormido(D)
function limitesDia(ev, D) {
  const vivos = ev.filter((e) => !e.borrado);
  const despertar = vivos.filter((e) => e.tipo === 'despertar' && dia(e.t) === D).sort((a, b) => ts(a.t) - ts(b.t))[0];
  const dormidos = vivos.filter((e) => e.tipo === 'dormido').sort((a, b) => ts(a.t) - ts(b.t));
  const desde = despertar ? ts(despertar.t) : ts(D + 'T04:00');
  // dormido(D): el primero tras el despertar de D, antes del mediodía de D+1
  const dormido = dormidos.find((e) => ts(e.t) > desde && ts(e.t) < ts(addDays(D, 1) + 'T12:00'));
  return { despertar, dormido };
}

export function derivarNoche(eventos, D, fichas = {}) {
  const ev = eventos.filter((e) => !e.borrado);
  const { despertar, dormido } = limitesDia(ev, D);
  const sig = limitesDia(ev, addDays(D, 1)).despertar;
  const prev = limitesDia(ev, addDays(D, -1));
  const tDesp = despertar ? ts(despertar.t) : null;
  const tDorm = dormido ? ts(dormido.t) : null;
  const tSig = sig ? ts(sig.t) : null;
  const ficha = fichas[D] || {};
  const entre = (tipo, a, b) => ev.filter((e) => e.tipo === tipo && a != null && b != null && ini(e) >= a && ini(e) < b).sort((x, y) => ini(x) - ini(y));

  // --- día D ---
  // Si se olvidó «Buenos días», el día empieza a las 04:00 (como en limitesDia) para no perder las siestas.
  const inicioDia = tDesp ?? ts(D + 'T04:00');
  const siestas = entre('siesta', inicioDia, tDorm ?? inicioDia + 20 * 3600);
  const suenoDia = siestas.length || tDesp != null ? siestas.reduce((a, s) => a + dur(s), 0) : null;
  const ultima = siestas[siestas.length - 1];

  // --- acostar ---
  const cuna = tDorm != null ? ev.filter((e) => e.tipo === 'a_la_cuna' && ts(e.t) <= tDorm && ts(e.t) > tDorm - 3 * 3600).sort((a, b) => ts(b.t) - ts(a.t))[0] : null;
  const tCuna = cuna ? ts(cuna.t) : null;
  const latencia = ficha.latencia_min != null ? ficha.latencia_min * 60 : tCuna != null ? tDorm - tCuna : null;
  const llanto = ficha.llanto_min != null ? ficha.llanto_min * 60
    : tCuna != null ? entre('llanto', tCuna, tDorm + 1).reduce((a, e) => a + Math.min(fin(e), tDorm) - ini(e), 0) : null;

  // --- noche D ---
  const tomas = entre('toma', tDorm, tSig);
  const desps = entre('despertar_noche', tDorm, tSig);
  // despertares que se solapan cuentan como uno solo
  const despSinToma = tDorm != null && tSig != null
    ? unir(desps, tDorm, tSig).filter(([a, b]) => !tomas.some((t) => ini(t) >= a && ini(t) <= b + TOMA_TRAS_DESPERTAR_S)) : [];
  // ¿necesitó ayuda? (campo ayuda del despertar: true = hubo que dormirle, false = solo, sin campo = sin dato).
  // Si dos apuntes se solapan, basta con que uno diga «ayuda»; si ninguno lo dice y alguno no tiene dato, sin dato.
  // La columna queda vacía si algún despertar de la noche no tiene dato (así no se cuenta de menos).
  const ayudaDe = ([a, b]) => {
    const vs = desps.filter((e) => ini(e) <= b && Math.max(ini(e), fin(e)) >= a).map((e) => e.ayuda);
    return vs.includes(true) ? true : vs.length && vs.every((v) => v === false) ? false : null;
  };
  const ayudas = despSinToma.map(ayudaDe);
  const suenoNoche = (n) => n.tDorm != null && n.tSig != null
    ? n.tSig - n.tDorm - unir(entre('despertar_noche', n.tDorm, n.tSig), n.tDorm, n.tSig).reduce((a, [i, f]) => a + f - i, 0) : null;
  const noche = suenoNoche({ tDorm, tSig });

  // tramos de sueño entre interrupciones
  let tramo = null;
  if (tDorm != null && tSig != null) {
    // Fase 7 (6-dic-2026, decisión del usuario): un despertar en el que se durmió solo (ayuda = false) no corta el
    // tramo; sí lo cortan las tomas, los despertares con ayuda y los que no tienen dato (como hasta ahora).
    const cortes = [...tomas, ...desps.filter((e) => e.ayuda !== false)].map((e) => [ini(e), fin(e)]).sort((a, b) => a[0] - b[0]);
    let desde = tDorm;
    for (const [a, b] of [...cortes, [tSig, tSig]]) {
      if (a > desde && (!tramo || a - desde > tramo.d)) tramo = { d: a - desde, a: desde, b: a };
      desde = Math.max(desde, b);
    }
  }

  // 24 h = noche anterior + día D
  const tDormPrev = prev.dormido ? ts(prev.dormido.t) : null;
  const nochePrev = suenoNoche({ tDorm: tDormPrev, tSig: tDesp });
  const s24 = nochePrev != null && suenoDia != null ? nochePrev + suenoDia : null;

  const n = Math.round((Date.parse(D) - Date.parse(N1)) / 864e5) + 1;
  return {
    fecha: D,
    noche_n: 'N' + n,
    despertar: hhmm(tDesp),
    siestas: siestas.length || tDesp != null ? siestas.length : null,
    sueno_dia_min: mins(suenoDia),
    ultima_vv_min: ultima && tDorm != null ? mins(tDorm - fin(ultima)) : null,
    lap_nap_min: ultima ? mins(dur(ultima)) : null,
    sueno_24h_min: mins(s24),
    bedtime: hhmm(tCuna),
    dormido: hhmm(tDorm),
    llanto_min: mins(llanto),
    latencia_min: mins(latencia),
    despierto_min: tDesp != null && tDorm != null ? mins(tDorm - tDesp - suenoDia) : null,
    despertar_sig: hhmm(tSig),
    tomas: tSig != null ? tomas.length : null,
    tomas_min: tSig != null ? mins(tomas.reduce((a, t) => a + dur(t), 0)) : null,   // tiempo total de tomas de la noche
    noche_mala: ficha.noche_mala ?? null,
    despertares: tSig != null ? despSinToma.length : null,
    despertares_ayuda: tSig != null && !ayudas.includes(null) ? ayudas.filter(Boolean).length : null,
    sueno_noche_min: mins(noche),
    tramo_largo: tramo ? hhmm(tramo.a) + '-' + hhmm(tramo.b) : null,
    tramo_largo_min: tramo ? mins(tramo.d) : null,
    notas: ficha.notas ?? null,
  };
}
