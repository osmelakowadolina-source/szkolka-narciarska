export const ZONE = 'Europe/Warsaw';
const localClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

export function schoolDate(ms = Date.now()) {
  const {year, month, day} = Object.fromEntries(localClock.formatToParts(ms).map(p => [p.type, p.value]));
  return `${year}-${month}-${day}`;
}

export function shiftDay(date, days) {
  const utc = new Date(`${date}T12:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

export function minutesOf(time) {
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

export function schoolInstant(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(minutesOf(time))) return NaN;
  const wall = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 16) !== `${date}T${time}`) return NaN;
  // Warsaw uses UTC+1 or UTC+2. Verify the wall clock, including DST gaps.
  for (const offset of [2, 1]) {
    const instant = wall - offset * 3600000;
    const p = Object.fromEntries(localClock.formatToParts(instant).map(x => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` === `${date}T${time}`) return instant;
  }
  return NaN;
}

export function timestampMs(value) {
  return typeof value === 'number' ? value : value?.toMillis?.() ?? NaN;
}

export function moneyCents(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const number = Number(value);
  const cents = Math.round(number * 100);
  return Number.isSafeInteger(cents) && cents >= 0 && cents <= 100000000 && Math.abs(number * 100 - cents) < 0.000001 ? cents : null;
}

export const priceCents = lesson => lesson.clientPriceCents ?? moneyCents(lesson.clientPrice);
export const payCents = lesson => lesson.instructorPayCents ?? moneyCents(lesson.instructorPay) ?? 0;
export const totalCents = (records, field) => records.reduce((sum, record) => sum + (field(record) ?? 0), 0);

export function normalizeInternationalPhone(value) {
  const compact = String(value ?? '').replace(/[\s().-]/g, '').replace(/^00/, '+');
  return /^\+[1-9]\d{3,14}$/.test(compact) ? compact : null;
}

export function isGroupLesson(lesson) {
  return lesson.lessonType === 'group' && (lesson.groupSize ?? 2) > 1;
}

export const GROUP_RATE_TIERS = [2, 3, 4, 5];

export function instructorRateTier(lesson) {
  return isGroupLesson(lesson) ? Math.min(lesson.groupSize ?? 2, 5) : 1;
}

export function groupRateFor(instructor, size) {
  return instructor.groupRates == null ? instructor.pricePerGroupLesson : instructor.groupRates[size];
}

export function instructorRateCents(instructor, lesson, config) {
  const individualRate = instructor.pricePerLesson ?? config.instructorRateDefault;
  const tier = instructorRateTier(lesson);
  const rate = tier > 1 ? groupRateFor(instructor, tier) ?? individualRate : individualRate;
  return moneyCents(rate);
}

export function durationOf(lesson, config) {
  const stored = lesson.durationMinutes;
  return Number.isInteger(stored) && stored > 0 ? stored : (config.legacyLessonDuration ?? 55);
}

export function lessonEnd(lesson, config) {
  return timestampMs(lesson.endsAt) || (schoolInstant(lesson.date, lesson.time) + durationOf(lesson, config) * 60000);
}

export function unpaid(lesson) {
  return !lesson.archivedAt && lesson.status !== 'cancelled' && lesson.status !== 'noshow'
    && lesson.paymentStatus !== 'paid' && lesson.paymentStatus !== 'refunded' && priceCents(lesson) !== 0;
}

export function payable(lesson) {
  const status = lesson.status ?? 'planned';
  return (status === 'planned' || status === 'completed') && unpaid(lesson) && (priceCents(lesson) ?? 0) > 0;
}

export function taught(lesson, config, now = Date.now()) {
  const status = lesson.status ?? 'planned';
  return (status === 'completed' || status === 'planned' && !lesson.archivedAt)
    && lessonEnd(lesson, config) <= now;
}

export const overlaps = (aStart, aEnd, bStart, bEnd) => aStart < bEnd && bStart < aEnd;
export const holdsTime = lesson => !lesson.archivedAt && lesson.status !== 'cancelled' && lesson.status !== 'noshow';

export function instructorStatistics(records, config, now = Date.now()) {
  const rows = new Map();
  for (const lesson of records) {
    const id = lesson.instructorId || '';
    if (!rows.has(id)) rows.set(id, {
      id, name: lesson.instructorName, total: 0, attended: 0, individual: 0, group: 0,
      planned: 0, cancelled: 0, noshow: 0, archived: 0,
      payout: 0, value: 0, outstanding: 0
    });
    const row = rows.get(id);
    row.total++;
    if (lesson.status === 'cancelled') row.cancelled++;
    else if (lesson.status === 'noshow') row.noshow++;
    else if (taught(lesson, config, now)) {
      row.attended++;
      if (isGroupLesson(lesson)) row.group++;
      else row.individual++;
      row.payout += payCents(lesson);
      row.value += priceCents(lesson) ?? 0;
      if (unpaid(lesson)) row.outstanding += priceCents(lesson) ?? 0;
    } else if (lesson.archivedAt) row.archived++;
    else row.planned++;
  }
  return [...rows.values()].sort((a,b)=>b.attended-a.attended || b.total-a.total ||
    (a.name || '').localeCompare(b.name || '', 'pl'));
}

export function lunchFor(date, config) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  const override = config.lunchBreakOverrides?.[day];
  const lunch = override ?? {enabled: config.lunchBreakEnabled, start: config.lunchBreakStart, duration: config.lunchBreakDuration};
  const start = minutesOf(lunch.start);
  if (!lunch.enabled || !Number.isFinite(start) || !(lunch.duration > 0)) return null;
  return {start, end: start + lunch.duration};
}

export function slotsFor(date, config) {
  const slots = [];
  const lunch = lunchFor(date, config);
  const duration = config.lessonDuration;
  const cadence = duration + (config.breakBetweenLessons ?? 0);
  if (!(duration > 0 && cadence > 0)) return {slots, lunch};
  let start = config.dayStart * 60;
  while (start + duration <= config.dayEnd * 60 && slots.length < 200) {
    if (lunch && overlaps(start, start + duration, lunch.start, lunch.end)) {
      start = lunch.end;
      continue;
    }
    slots.push(start);
    start += cadence;
  }
  return {slots, lunch};
}

export function absenceOverlaps(item, date, instructorId, start, end) {
  return item.date === date && item.instructorId === instructorId &&
    (item.allDay || overlaps(start, end, minutesOf(item.startTime), minutesOf(item.endTime)));
}

export function scheduleIssue(candidate, day, absences, config, instructor, options = {}) {
  const start = minutesOf(candidate.time);
  const duration = durationOf(candidate, config);
  const end = start + duration;
  const instant = schoolInstant(candidate.date, candidate.time);
  if (!instructor || !Number.isFinite(instant)) return 'nieprawidłowy termin lub instruktor';
  if (!options.allowPast && instant < (options.now ?? Date.now())) return 'termin już się rozpoczął';
  if (start < config.dayStart * 60 || end > config.dayEnd * 60) return 'poza godzinami pracy';
  if (options.gridOnly && !slotsFor(candidate.date, config).slots.includes(start)) return 'inna siatka godzin tego dnia';
  const lunch = lunchFor(candidate.date, config);
  if (lunch && overlaps(start, end, lunch.start, lunch.end)) return 'przerwa obiadowa';
  if (absences.some(a => absenceOverlaps(a, candidate.date, candidate.instructorId, start, end))) return 'nieobecność';

  const scheduled = day.filter(l => l.date === candidate.date && l.instructorId === candidate.instructorId
    && (!candidate.id || l.id !== candidate.id) && holdsTime(l));
  const gap = config.breakBetweenLessons ?? 0;
  const intervals = scheduled.map(l => {
    const start = minutesOf(l.time);
    return {start, end: start + durationOf(l, config)};
  });
  if (intervals.some(x => overlaps(start, end, x.start, x.end))) return 'kolizja z innymi zajęciami';
  if (gap > 0 && intervals.some(x => overlaps(start, end, x.start - gap, x.end + gap))) return 'za krótka przerwa między zajęciami';
  const used = scheduled.reduce((sum, l) => sum + durationOf(l, config), 0);
  if (instructor.maxHoursPerDay > 0 && used + duration > instructor.maxHoursPerDay * 60) return 'dzienny limit godzin';

  if (instructor.breakEnabled) {
    const required = instructor.breakDuration || 15;
    const maximum = instructor.breakAfterLessons || 3;
    const proposed = {start, end};
    const ordered = [...intervals, proposed].sort((a, b) => a.start - b.start);
    const index = ordered.indexOf(proposed);
    let first = index;
    let last = index;
    while (first > 0 && ordered[first].start - ordered[first - 1].end < required) first--;
    while (last + 1 < ordered.length && ordered[last + 1].start - ordered[last].end < required) last++;
    if (last - first + 1 > maximum) return 'przerwa osobista instruktora';
  }
  return null;
}

export function paymentEntries(lesson) {
  const events = Object.values(lesson.paymentEvents ?? {});
  const legacy = lesson.legacyPayment ?? (!events.length && lesson.paymentStatus === 'paid' ? {
    at: lesson.paidAt, method: lesson.paymentMethod, amountCents: lesson.paidAmountCents ?? priceCents(lesson), kind: 'payment'
  } : null);
  return legacy ? [legacy, ...events] : events;
}

export function cashForDay(records, date, cashOnly = false) {
  return records.flatMap(paymentEntries).reduce((sum, event) => {
    if (cashOnly && event.method !== 'cash') return sum;
    const at = timestampMs(event.kind === 'void' ? event.originalAt : event.at);
    if (!Number.isFinite(at) || schoolDate(at) !== date) return sum;
    return sum + (event.kind === 'payment' ? 1 : -1) * (event.amountCents ?? 0);
  }, 0);
}
