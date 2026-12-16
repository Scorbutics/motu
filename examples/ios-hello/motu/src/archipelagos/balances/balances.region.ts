import type { Expense, Member } from '../../shared/sample';

/** The balances screen's region state (BalancesHost, Sources/SettleKit/BalancesScreen.swift). */
export interface BalancesRegion {
  /** HOST-FED: BalancesHost holds the group (the sample on a first launch). */
  members: Member[];
  /** HOST-FED: moves when a payment is marked paid; BalancesHost records it as a repayment. */
  expenses: Expense[];
  /** Who "you" are: a member id, null for nobody yet. PRODUCED by `picker` (its `pick`). */
  me: string | null;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedBalancesKeys = 'me';
