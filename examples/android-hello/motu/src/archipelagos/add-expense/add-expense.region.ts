import type { Draft, Member } from '../../shared/sample';

/** The add-expense screen's region state. */
export interface AddExpenseRegion {
  /** HOST-FED: AddExpenseActivity reads the group's members from LedgerStore. */
  members: Member[];
  /** The expense as typed so far. PRODUCED by `form` (its `draft`); `preview` reads it. */
  draft: Draft;
}

export type ProducedAddExpenseKeys = 'draft';
