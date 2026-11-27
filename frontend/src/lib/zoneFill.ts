/**
 * A zone's fill: the team colour, stronger the better its field-goal percentage, from 20% of the colour at 0% to all
 * of it at 100%: orange (primary) for home, cyan (secondary) for away.
 */
export const zoneFill = (percent: number, away: boolean) =>
  `color-mix(in oklab, var(--color-${away ? "secondary" : "primary"}) ${Math.round(20 + 0.8 * percent)}%, var(--color-base-200))`;
