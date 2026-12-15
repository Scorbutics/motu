// The app's SAMPLE GROUP — the file a first launch starts from (LedgerStore reads
// app/src/main/res/raw/sample_group.json). Evidence and the lagoon's seeds take their data from it, so
// a preview shows exactly what the app ships, in the field names its data classes use (Ledger.kt).
import sample from '../../../app/src/main/res/raw/sample_group.json';

/** `data class Member(val id: String, val name: String)`, as the sample spells it. */
export type Member = (typeof sample.members)[number];

/** `data class Expense(id, title, cents, paidBy, shares, day, kind = SPENT)`, as the sample spells it. */
export interface Expense {
  id: string;
  title: string;
  cents: number;
  paidBy: string;
  shares: string[];
  day: string;
  kind?: 'SPENT' | 'REPAYMENT';
}

/**
 * `data class Draft(title = "", amount = "", paidBy: String? = null, shares = emptyList())` in Ledger.kt:
 * an expense as typed so far. The sample has none; its shape is the data class's.
 */
export interface Draft {
  title: string;
  amount: string;
  paidBy: string | null;
  shares: string[];
}

export const groupName: string = sample.name;
export const members: Member[] = sample.members;
export const expenses: Expense[] = sample.expenses as Expense[];

/** AddExpenseActivity's starting draft while nobody is "me": no payer, split between everyone. */
export const startDraft: Draft = { title: '', amount: '', paidBy: null, shares: members.map((m) => m.id) };
