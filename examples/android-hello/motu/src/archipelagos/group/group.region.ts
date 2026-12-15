import type { Expense, Member } from '../../shared/sample';

/** The group screen's region state. */
export interface GroupRegion {
  /** HOST-FED: MainActivity reads the group from LedgerStore. */
  groupName: string;
  members: Member[];
  expenses: Expense[];
  /** HOST-FED: the member id People last said is "me"; null until then. */
  me: string | null;
  /** Whose expenses the list shows (a member id, null for everyone). PRODUCED by `filter` (its `select`). */
  filter: string | null;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedGroupKeys = 'filter';
