// The app's SAMPLE GROUP: the file a first launch starts from (SettleKit's Sample.group reads
// Sources/SettleKit/Resources/sample_group.json). Evidence and the lagoon's seeds take their data from
// it, in the field names the app's Codable types use (Sources/SettleLedger/Ledger.swift).
import sample from '../../../Sources/SettleKit/Resources/sample_group.json';

/** `struct Member: Codable { id, name }`, as the sample spells it. */
export type Member = (typeof sample.members)[number];

/** `struct Expense: Codable { id, title, cents, paidBy, shares, day, kind = .spent }`, as the sample spells it. */
export interface Expense {
  id: string;
  title: string;
  cents: number;
  paidBy: string;
  shares: string[];
  day: string;
  kind?: 'SPENT' | 'REPAYMENT';
}

/** `struct Transfer: Codable { from, to, cents }`: what SettlePlan's `onSettle` reports. */
export interface Transfer {
  from: string;
  to: string;
  cents: number;
}

export const groupName: string = sample.name;
export const members: Member[] = sample.members;
export const expenses: Expense[] = sample.expenses as Expense[];
