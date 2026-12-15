import type { Member } from '../../shared/sample';

/** The people screen's region state. */
export interface PeopleRegion {
  /** HOST-FED: from LedgerStore; PeopleActivity reads it again after someone is added. */
  members: Member[];
  /** The member holding the phone. PRODUCED by `people` (its `me`). */
  me: string | null;
}

export type ProducedPeopleKeys = 'me';
