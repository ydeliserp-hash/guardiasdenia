'use strict';

/**
 * Calendario de guardias en formato .ics (RFC 5545), para que el iPhone, Google
 * Calendar, Outlook… se suscriban a él.
 *
 * El rojo: un calendario suscrito lo pinta cada programa con el color que elige
 * su dueño, y casi ninguno hace caso del que trae el archivo. Aquí se declara
 * por si alguno lo usa, pero lo único que se ve rojo en todos es el 🔴 del título.
 */

const { toISODate, addDays } = require('../utils/dates');

/** Dentro de un texto, la barra, el punto y coma, la coma y los saltos van escapados. */
const texto = (s) => String(s)
  .replace(/[\\;,]/g, '\\$&')
  .replace(/\r\n|\r|\n/g, '\\n');

/** Ninguna línea pasa de 75 octetos: lo que no cabe sigue en la siguiente, tras un espacio. */
function plegar(linea) {
  let salida = '';
  let octetos = 0;
  for (const letra of linea) { // letra a letra: ni una é ni un 🔴 se parten por la mitad
    const n = Buffer.byteLength(letra);
    if (octetos + n > 75) {
      salida += '\r\n ';
      octetos = 1;
    }
    salida += letra;
    octetos += n;
  }
  return salida;
}

const dia = (iso) => iso.replace(/-/g, '');

// Va siempre: un calendario sin ninguna guardia todavía necesita algo dentro para ser válido.
const ZONA = [
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Madrid',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'TZNAME:CEST',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'TZNAME:CET',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

/**
 * @param nombre      cómo se llamará el calendario
 * @param descripcion una frase que lo explica
 * @param eventos     [{ uid, fecha, titulo, detalle, lugar?, roja, ocupado }], de día completo.
 *                    El uid no debe cambiar entre lecturas: es lo que evita duplicados.
 */
function calendario({ nombre, descripcion, eventos }) {
  // Con la fecha y no con la hora, el archivo no cambia si no cambian las guardias.
  const sello = `${dia(toISODate(new Date()))}T000000Z`;
  const lineas = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Guardias H.U. Denia//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `NAME:${texto(nombre)}`,
    `X-WR-CALNAME:${texto(nombre)}`,
    `X-WR-CALDESC:${texto(descripcion)}`,
    'X-WR-TIMEZONE:Europe/Madrid',
    'COLOR:red',
    'X-APPLE-CALENDAR-COLOR:#E53935',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...ZONA,
  ];
  for (const e of eventos) {
    lineas.push(
      'BEGIN:VEVENT',
      `UID:${e.uid}@guardiasdenia`,
      `DTSTAMP:${sello}`,
      `DTSTART;VALUE=DATE:${dia(e.fecha)}`,
      `DTEND;VALUE=DATE:${dia(addDays(e.fecha, 1))}`,
      `SUMMARY:${texto((e.roja ? '🔴 ' : '') + e.titulo)}`,
      `DESCRIPTION:${texto(e.detalle)}`,
      ...(e.lugar ? [`LOCATION:${texto(e.lugar)}`] : []),
      'CATEGORIES:Guardia',
      ...(e.roja ? ['COLOR:red'] : []),
      `TRANSP:${e.ocupado ? 'OPAQUE' : 'TRANSPARENT'}`,
      'END:VEVENT',
    );
  }
  lineas.push('END:VCALENDAR');
  return lineas.map(plegar).join('\r\n') + '\r\n';
}

module.exports = { calendario };
