import type { ClassCode } from '../trains/journey.model';
import type { BerthType } from './berth.model';

// How berths repeat inside a coach. A coach is made of "bays" (compartments);
// the pattern of berth types repeats every bay.
//   SL / 3A bay (8 berths): 1 LB, 2 MB, 3 UB, 4 LB, 5 MB, 6 UB, 7 SL, 8 SU
//   2A bay      (6 berths): 1 LB, 2 UB, 3 LB, 4 UB, 5 SL, 6 SU  (no middle berth)
//   1A cabin    (2 berths): 1 LB, 2 UB
type CoachLayout = { prefix: string; berthsPerCoach: number; bayPattern: readonly BerthType[] };

export const COACH_LAYOUTS: Record<ClassCode, CoachLayout> = {
  SL: { prefix: 'S', berthsPerCoach: 72, bayPattern: ['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU'] },
  '3A': { prefix: 'B', berthsPerCoach: 72, bayPattern: ['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU'] },
  '2A': { prefix: 'A', berthsPerCoach: 48, bayPattern: ['LB', 'UB', 'LB', 'UB', 'SL', 'SU'] },
  '1A': { prefix: 'H', berthsPerCoach: 24, bayPattern: ['LB', 'UB'] },
};

// Berth numbers start at 1. Example: SL berth 15 -> position (15-1) % 8 = 6 -> 'SL'.
export function berthTypeFor(cls: ClassCode, berthNo: number): BerthType {
  const { bayPattern, berthsPerCoach } = COACH_LAYOUTS[cls];
  if (!Number.isInteger(berthNo) || berthNo < 1 || berthNo > berthsPerCoach) {
    throw new RangeError(`Berth ${berthNo} does not exist in a ${cls} coach`);
  }
  return bayPattern[(berthNo - 1) % bayPattern.length]!;
}

export type BerthSpec = { class: ClassCode; coach: string; berthNo: number; type: BerthType };

// All berths of `coachCount` coaches of one class, e.g. 2 coaches of 3A -> B1 + B2 = 144 berths.
export function buildClassBerths(cls: ClassCode, coachCount: number): BerthSpec[] {
  const { prefix, berthsPerCoach } = COACH_LAYOUTS[cls];
  const berths: BerthSpec[] = [];
  for (let c = 1; c <= coachCount; c++) {
    for (let n = 1; n <= berthsPerCoach; n++) {
      berths.push({ class: cls, coach: `${prefix}${c}`, berthNo: n, type: berthTypeFor(cls, n) });
    }
  }
  return berths;
}
