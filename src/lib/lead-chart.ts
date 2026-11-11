import type { Series } from "./tween.ts";

export function roundStep(value: number) {
  const power = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return ([1, 2, 5, 10].find(n => n * power >= value) ?? 10) * power;
}

export function leadPoints(series: Series) {
  return series.minutes.map((minute, i) => ({ minute, home: series.home[i] ?? 0, away: series.away[i] ?? 0,
    lead: (series.home[i] ?? 0) - (series.away[i] ?? 0) }));
}

export function leadScale(series: Series) {
  const points = leadPoints(series);
  const step = roundStep(Math.max(1, ...points.map(p => Math.abs(p.lead))) / 3);
  const bound = Math.max(step, Math.ceil(Math.max(0, ...points.map(p => Math.abs(p.lead))) / step) * step);
  const last = Math.max(1, ...series.minutes);
  const minuteStep = roundStep(last / 5);
  return { step, bound, last, minuteStep };
}
