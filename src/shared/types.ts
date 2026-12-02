// Domain types shared by the server, the MCP server and the web app.
// Every amount here is in major units of the user's currency (e.g. 1234.5).

export const GROUPS = ["needs", "wants", "savings", "debt"] as const;
export type Group = (typeof GROUPS)[number];

/** The 50/30/20 guide: needs, wants, and savings plus extra debt payoff, as shares of income. */
export const SPLIT_TARGETS = { needs: 0.5, wants: 0.3, savings: 0.2 } as const;

export type TxType = "expense" | "income";
export type PlanSource = "auto" | "claude" | "manual";

export interface Settings {
  currency: string;
  locale: string;
  onboarded: boolean;
}

export interface Category {
  id: number;
  name: string;
  group: Group;
  archived: boolean;
  /** True when the category is a savings goal's envelope. */
  isGoal: boolean;
}

export interface IncomeSource {
  id: number;
  name: string;
  /** Monthly take-home amount. */
  amount: number;
  active: boolean;
}

export interface Bill {
  id: number;
  name: string;
  amount: number;
  /** Day of the month it is due, 1-31 (31 means the last day in short months). */
  dueDay: number;
  categoryId: number;
  category: string;
  active: boolean;
}

export interface Goal {
  id: number;
  name: string;
  categoryId: number;
  target: number;
  /** Amount already saved before tracking started. */
  startingAmount: number;
  /** startingAmount plus every expense recorded in the goal's category. */
  saved: number;
  remaining: number;
  /** "YYYY-MM" or null for no deadline. */
  targetMonth: string | null;
  /** Months left including the current one; null without a deadline; 0 or less when overdue. */
  monthsLeft: number | null;
  /** What to set aside each month to finish on time (no deadline: spread over 12 months). */
  monthlyNeeded: number;
  active: boolean;
}

export interface Transaction {
  id: number;
  date: string;
  amount: number;
  type: TxType;
  payee: string;
  categoryId: number | null;
  category: string | null;
  note: string;
}

export interface CategoryLine {
  categoryId: number;
  name: string;
  group: Group;
  isGoal: boolean;
  archived: boolean;
  planned: number;
  spent: number;
  /** planned - spent; negative when overspent. */
  remaining: number;
  /** Total of active bills filed under this category. */
  billTotal: number;
}

export interface GroupTotal {
  planned: number;
  spent: number;
  /** planned / expected income, or null when there is no income. */
  share: number | null;
}

export interface MonthOverview {
  month: string;
  currency: string;
  income: {
    /** What the plan should balance against: the override when set, else the income sources. */
    expected: number;
    /** Income transactions recorded this month. */
    received: number;
    fromSources: number;
    override: number | null;
  };
  planned: number;
  spent: number;
  remaining: number;
  /** expected income - planned; negative means the plan assigns more than the income. */
  unassigned: number;
  /** Expenses with no category this month. */
  uncategorized: number;
  groups: Record<Group, GroupTotal>;
  categories: CategoryLine[];
  pace: {
    isCurrentMonth: boolean;
    daysInMonth: number;
    dayOfMonth: number | null;
    /** Days left including today, for the current month only. */
    daysLeft: number | null;
    /** Unspent money in needs and wants categories that have no bills. */
    leftToSpend: number;
    /** leftToSpend / daysLeft, for the current month only. */
    dailyAllowance: number | null;
  };
  plan: { source: PlanSource | null; note: string | null; updatedAt: string | null };
}

export interface PlanLine {
  categoryId: number;
  name: string;
  group: Group;
  amount: number;
  /** The amount planned right now, before this proposal. */
  current: number;
  reason: string;
}

export interface PlanProposal {
  month: string;
  income: number;
  lines: PlanLine[];
  split: Record<Group, number>;
  unassigned: number;
  warnings: string[];
  applied: boolean;
}

export interface Insight {
  kind: "over" | "unplanned" | "pace" | "bill" | "goal" | "unassigned" | "trend" | "income";
  tone: "warn" | "info" | "good";
  text: string;
  categoryId?: number;
}

export interface MonthInsights {
  month: string;
  items: Insight[];
  upcomingBills: { name: string; amount: number; dueDate: string; category: string }[];
  topSpending: { category: string; amount: number }[];
}

/** Something the user asked Buddy to remember across chats (a preference, a plan, a fact about their money). */
export interface Memory {
  id: number;
  text: string;
  createdAt: string;
}

export interface Setup {
  settings: Settings;
  incomes: IncomeSource[];
  bills: Bill[];
  goals: Goal[];
  categories: Category[];
}
