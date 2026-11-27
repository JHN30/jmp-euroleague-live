// FIBA half-court geometry in the feed's own frame: centimetres from the hoop, +y toward the half-court line,
// +x toward the shooter's right. The zone classifier and the court drawing both read these constants, so the zones
// cannot drift from the lines on the floor.
export const COURT = {
  halfWidth: 750,
  baselineY: -157.5,
  halfCourtY: 1242.5,
  laneHalfWidth: 245,
  freeThrowY: 422.5,
  freeThrowRadius: 180,
  restrictedRadius: 125,
  restrictedEndY: -37.5,
  threePointRadius: 675,
  threePointSidelineX: 660,
  backboardY: -37.5,
  backboardHalfWidth: 90,
  rimRadius: 22.5,
  centerCircleRadius: 180,
};

// Where the straight three-point segment ends and the arc begins.
export const CORNER_THREE_MAX_Y = Math.sqrt(COURT.threePointRadius ** 2 - COURT.threePointSidelineX ** 2);

// Angles are measured from the baseline direction: under CORNER a shot is in the corner, from CORNER up to WING it is
// on the wing, and from WING to straight on (90) it is central.
export const CORNER_ANGLE = 36;
export const WING_ANGLE = 72;
// 30 ft.
export const DEEP_THREE_DISTANCE = 914;

// The court is drawn landscape: the hoop on the left, the half-court line on the right and the shooter's right
// toward the top of the picture, as on EuroLeague's own shot chart. The feed's negative COORD_X is the shooter's right
// (checked shot by shot against that chart), so the picture is the feed's frame reflected across the diagonal.
export function toScreen(coordX: number, coordY: number) {
  return { x: coordY, y: coordX };
}

// Where a shot is drawn: a shot past the half-court line sits on the line, at its own lateral position.
export function plotPosition(coordX: number, coordY: number) {
  return toScreen(coordX, Math.min(coordY, COURT.halfCourtY));
}

// Drawing constants shared by every court picture. The floor is drawn in the feed's frame and mapped into the landscape
// picture by one transform (the same as `toScreen`), so shapes use the same numbers as the classifier.
export const FLOOR_TRANSFORM = "matrix(0 1 1 0 0 0)";
// The straight-and-arc outline of the three-point line, open toward the baseline.
export const THREE_POINT_LINE = `M ${-COURT.threePointSidelineX},${COURT.baselineY} L ${-COURT.threePointSidelineX},${CORNER_THREE_MAX_Y} A ${COURT.threePointRadius} ${COURT.threePointRadius} 0 0 0 ${COURT.threePointSidelineX},${CORNER_THREE_MAX_Y} L ${COURT.threePointSidelineX},${COURT.baselineY}`;
// The backcourt strip beyond the half-court line, and the picture's view box (hoop side to strip, full width).
export const STRIP_FROM = COURT.halfCourtY + 30;
export const STRIP_TO = COURT.halfCourtY + 160;
export const COURT_VIEW = {
  x: COURT.baselineY - 10,
  y: -COURT.halfWidth - 10,
  w: STRIP_TO + 10 - (COURT.baselineY - 10),
  h: 2 * COURT.halfWidth + 20,
};

const VIEW_CX = COURT_VIEW.x + COURT_VIEW.w / 2;
const VIEW_CY = COURT_VIEW.y + COURT_VIEW.h / 2;
/**
 * The away court beside the home one is turned 180 degrees about the view's centre, so the two halves read as one full
 * court (a turn, not a mirror, keeps each team's left and right corners where they are). Shapes are drawn inside
 * `COURT_TURN`; labels stay upright and move to `turned(x, y)`.
 */
export const COURT_TURN = `rotate(180 ${VIEW_CX} ${VIEW_CY})`;
export const turned = (x: number, y: number) => ({ x: 2 * VIEW_CX - x, y: 2 * VIEW_CY - y });

/**
 * The widest a full-size court (with its team header) may be so it still fits the window height below the site header,
 * panel title, two-line team header, and the line under the court; never narrower than 16rem.
 */
export const FIT_SCREEN_WIDTH = `max(16rem, calc((100dvh - 26rem) * ${COURT_VIEW.w / COURT_VIEW.h}))`;
