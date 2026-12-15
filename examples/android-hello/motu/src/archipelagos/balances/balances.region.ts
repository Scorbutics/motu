import type { Expense, Member } from '../../shared/sample';

/** The balances screen's region state: all of it HOST-FED by BalancesActivity from LedgerStore. */
export interface BalancesRegion {
  members: Member[];
  /** Moves when a payment is marked paid: BalancesActivity records it and reads the group again. */
  expenses: Expense[];
  me: string | null;
}

export type ProducedBalancesKeys = never;
