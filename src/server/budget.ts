import { DEFAULT_CATEGORIES, inTransaction, type SqlDatabase, type SqlStatement, type SqlValue } from "./schema.ts";
import { NO_DEADLINE_MONTHS, planBudget } from "./planner.ts";
import { addMonths, daysInMonth, isoDate, isRealDate, monthLabel, monthOfDate, monthsBetween, MONTH_RE } from "../shared/dates.ts";
import { formatMoney, fromCents, isCurrencyCode, toCents } from "../shared/money.ts";
import {
  GROUPS,
  SPLIT_TARGETS,
  type Bill,
  type Category,
  type CategoryLine,
  type Goal,
  type Group,
  type IncomeSource,
  type Insight,
  type Memory,
  type MonthInsights,
  type MonthOverview,
  type PlanProposal,
  type PlanSource,
  type Settings,
  type Setup,
  type Transaction,
  type TxType,
} from "../shared/types.ts";

/** An error whose message is meant for the user (or Claude) to read and act on. */
export class UserError extends Error {
  name = "UserError";
}

/** A category by id, or by name (case-insensitive). */
export type CategoryRef = number | string;

export interface NewTransaction {
  date?: string;
  amount: number;
  type?: TxType;
  payee?: string;
  category?: CategoryRef | null;
  note?: string;
}

type CategoryRow = { id: number; name: string; grp: Group; archived: number; goal_id: number | null };
type IncomeRow = { id: number; name: string; amount_cents: number; active: number };
type BillRow = { id: number; name: string; amount_cents: number; due_day: number; category_id: number; category: string; active: number };
type GoalRow = {
  id: number;
  name: string;
  category_id: number;
  target_cents: number;
  starting_cents: number;
  target_month: string | null;
  active: number;
  contributed: number;
};
type TxRow = {
  id: number;
  date: string;
  amount_cents: number;
  type: TxType;
  payee: string;
  category_id: number | null;
  category: string | null;
  note: string;
};
type MonthRow = { month: string; income_cents: number | null; plan_source: PlanSource | null; plan_note: string | null; updated_at: string | null };

const CATEGORY_SQL = `SELECT c.id, c.name, c.grp, c.archived, g.id AS goal_id
  FROM categories c LEFT JOIN goals g ON g.category_id = c.id`;
const BILL_SQL = `SELECT b.id, b.name, b.amount_cents, b.due_day, b.category_id, c.name AS category, b.active
  FROM bills b JOIN categories c ON c.id = b.category_id`;
const TX_SQL = `SELECT t.id, t.date, t.amount_cents, t.type, t.payee, t.category_id, c.name AS category, t.note
  FROM transactions t LEFT JOIN categories c ON c.id = t.category_id`;
const GOAL_SQL = (contributedBefore: boolean) => `SELECT g.id, g.name, g.category_id, g.target_cents, g.starting_cents, g.target_month, g.active,
  COALESCE((SELECT SUM(t.amount_cents) FROM transactions t
            WHERE t.category_id = g.category_id AND t.type = 'expense'${contributedBefore ? " AND t.date < ?" : ""}), 0) AS contributed
  FROM goals g`;

const toCategory = (r: CategoryRow): Category => ({
  id: r.id,
  name: r.name,
  group: r.grp,
  archived: r.archived === 1,
  isGoal: r.goal_id !== null,
});
const toTransaction = (r: TxRow): Transaction => ({
  id: r.id,
  date: r.date,
  amount: fromCents(r.amount_cents),
  type: r.type,
  payee: r.payee,
  categoryId: r.category_id,
  category: r.category,
  note: r.note,
});
const toBill = (r: BillRow): Bill => ({
  id: r.id,
  name: r.name,
  amount: fromCents(r.amount_cents),
  dueDay: r.due_day,
  categoryId: r.category_id,
  category: r.category,
  active: r.active === 1,
});

/** Keeps the memory list (sent with every chat message) short. */
const MAX_MEMORIES = 100;

const flag = (value: boolean | undefined) => (value === undefined ? null : value ? 1 : 0);
const pct = (share: number) => `${Math.round(share * 100)}%`;
const pad = (n: number) => String(n).padStart(2, "0");

function cleanName(name: string, what: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) throw new UserError(`${what} needs a name.`);
  if (clean.length > 60) throw new UserError(`${what} names can be at most 60 characters.`);
  return clean;
}

function assertMonth(month: string): void {
  if (!MONTH_RE.test(month)) throw new UserError(`"${month}" is not a month. Use YYYY-MM, for example 2026-12.`);
}

function cents(amount: number, what: string, { allowZero = true } = {}): number {
  const value = toCents(amount);
  if (value < 0 || (!allowZero && value === 0)) throw new UserError(`${what} must be ${allowZero ? "zero or more" : "above zero"}.`);
  return value;
}

/**
 * Every budget operation. The web app, the in-app Claude assistant and the MCP
 * server all go through this class (via tools.ts), so they behave the same.
 */
export class Budget {
  readonly db: SqlDatabase;
  readonly now: () => Date;
  readonly statements = new Map<string, SqlStatement>();

  constructor(db: SqlDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  // ---------------------------------------------------------------- helpers

  stmt(sql: string): SqlStatement {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }
  get<T>(sql: string, ...params: SqlValue[]): T | undefined {
    return this.stmt(sql).get(...params) as unknown as T | undefined;
  }
  all<T>(sql: string, ...params: SqlValue[]): T[] {
    return this.stmt(sql).all(...params) as unknown as T[];
  }
  run(sql: string, ...params: SqlValue[]) {
    return this.stmt(sql).run(...params);
  }

  today(): string {
    return isoDate(this.now());
  }
  currentMonth(): string {
    return monthOfDate(this.now());
  }
  /** Formats cents in the user's currency and locale. */
  formatter(): (cents: number) => string {
    const { currency, locale } = this.getSettings();
    return (value) => formatMoney(value, currency, { locale });
  }

  // --------------------------------------------------------------- settings

  getSettings(): Settings {
    const rows = this.all<{ key: string; value: string }>("SELECT key, value FROM settings");
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      currency: map.get("currency") ?? "USD",
      locale: map.get("locale") ?? "en-US",
      onboarded: map.get("onboarded") === "1",
    };
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const set = (key: string, value: string) =>
      this.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
    if (patch.currency !== undefined) {
      const code = patch.currency.trim().toUpperCase();
      if (!isCurrencyCode(code)) throw new UserError(`"${patch.currency}" is not a currency code. Use one like USD, EUR, GBP or INR.`);
      set("currency", code);
    }
    if (patch.locale !== undefined) {
      let locale: string;
      try {
        [locale] = Intl.getCanonicalLocales(patch.locale);
      } catch {
        throw new UserError(`"${patch.locale}" is not a locale, e.g. en-US or en-IN.`);
      }
      set("locale", locale);
    }
    if (patch.onboarded !== undefined) set("onboarded", patch.onboarded ? "1" : "0");
    return this.getSettings();
  }

  // ------------------------------------------------------------- categories

  listCategories(includeArchived = false): Category[] {
    const where = includeArchived ? "" : " WHERE c.archived = 0";
    return this.all<CategoryRow>(`${CATEGORY_SQL}${where} ORDER BY c.sort, c.id`).map(toCategory);
  }

  /** Find a category by id or name; the error lists what exists so Claude can retry. */
  category(ref: CategoryRef): Category {
    let row: CategoryRow | undefined;
    if (typeof ref === "number") {
      row = this.get<CategoryRow>(`${CATEGORY_SQL} WHERE c.id = ?`, ref);
    } else {
      const name = ref.trim();
      row = this.get<CategoryRow>(`${CATEGORY_SQL} WHERE c.name = ? COLLATE NOCASE`, name);
      if (!row && /^\d+$/.test(name)) row = this.get<CategoryRow>(`${CATEGORY_SQL} WHERE c.id = ?`, Number(name));
    }
    if (!row) {
      const names = this.listCategories().map((c) => c.name).join(", ");
      throw new UserError(`There is no category "${ref}". Categories: ${names}.`);
    }
    return toCategory(row);
  }

  saveCategory(input: { id?: number; name: string; group: Group; archived?: boolean }): Category {
    const name = cleanName(input.name, "A category");
    const clash = this.get<{ id: number }>("SELECT id FROM categories WHERE name = ? COLLATE NOCASE", name);
    if (clash && clash.id !== input.id) throw new UserError(`A category called "${name}" already exists.`);
    if (input.id !== undefined) {
      const current = this.category(input.id);
      if (current.isGoal && input.group !== "savings") throw new UserError(`"${current.name}" holds a savings goal, so it stays in savings.`);
      this.run(
        "UPDATE categories SET name = ?, grp = ?, archived = COALESCE(?, archived) WHERE id = ?",
        name,
        input.group,
        flag(input.archived),
        input.id,
      );
      return this.category(input.id);
    }
    const { next } = this.get<{ next: number }>("SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM categories")!;
    const { lastInsertRowid } = this.run(
      "INSERT INTO categories (name, grp, archived, sort) VALUES (?, ?, ?, ?)",
      name,
      input.group,
      input.archived ? 1 : 0,
      next,
    );
    return this.category(Number(lastInsertRowid));
  }

  // ---------------------------------------------------------------- incomes

  listIncomes(): IncomeSource[] {
    return this.all<IncomeRow>("SELECT id, name, amount_cents, active FROM income_sources ORDER BY id").map((r) => ({
      id: r.id,
      name: r.name,
      amount: fromCents(r.amount_cents),
      active: r.active === 1,
    }));
  }

  saveIncome(input: { id?: number; name: string; amount: number; active?: boolean }): IncomeSource {
    const name = cleanName(input.name, "An income source");
    const amount = cents(input.amount, "Income");
    let id = input.id;
    if (id !== undefined) {
      this.requireRow("income_sources", id, "income source");
      this.run("UPDATE income_sources SET name = ?, amount_cents = ?, active = COALESCE(?, active) WHERE id = ?", name, amount, flag(input.active), id);
    } else {
      id = Number(this.run("INSERT INTO income_sources (name, amount_cents, active) VALUES (?, ?, ?)", name, amount, input.active === false ? 0 : 1).lastInsertRowid);
    }
    return this.listIncomes().find((i) => i.id === id)!;
  }

  // ------------------------------------------------------------------ bills

  listBills(): Bill[] {
    return this.all<BillRow>(`${BILL_SQL} ORDER BY b.due_day, b.id`).map(toBill);
  }

  saveBill(input: { id?: number; name: string; amount: number; dueDay: number; category: CategoryRef; active?: boolean }): Bill {
    const name = cleanName(input.name, "A bill");
    const amount = cents(input.amount, "A bill amount");
    if (!Number.isInteger(input.dueDay) || input.dueDay < 1 || input.dueDay > 31) throw new UserError("The due day must be a day of the month, 1 to 31.");
    const category = this.category(input.category);
    let id = input.id;
    if (id !== undefined) {
      this.requireRow("bills", id, "bill");
      this.run(
        "UPDATE bills SET name = ?, amount_cents = ?, due_day = ?, category_id = ?, active = COALESCE(?, active) WHERE id = ?",
        name,
        amount,
        input.dueDay,
        category.id,
        flag(input.active),
        id,
      );
    } else {
      id = Number(
        this.run(
          "INSERT INTO bills (name, amount_cents, due_day, category_id, active) VALUES (?, ?, ?, ?, ?)",
          name,
          amount,
          input.dueDay,
          category.id,
          input.active === false ? 0 : 1,
        ).lastInsertRowid,
      );
    }
    return toBill(this.get<BillRow>(`${BILL_SQL} WHERE b.id = ?`, id)!);
  }

  // ------------------------------------------------------------------ goals

  listGoals(): Goal[] {
    const month = this.currentMonth();
    return this.all<GoalRow>(`${GOAL_SQL(false)} ORDER BY g.id`).map((r) => this.toGoal(r, month));
  }

  toGoal(r: GoalRow, month: string): Goal {
    const saved = r.starting_cents + r.contributed;
    const remaining = Math.max(0, r.target_cents - saved);
    const monthsLeft = r.target_month ? monthsBetween(month, r.target_month) + 1 : null;
    // No deadline: spread over 12 months. Overdue: the rest is due now.
    const spread = monthsLeft === null ? NO_DEADLINE_MONTHS : Math.max(1, monthsLeft);
    return {
      id: r.id,
      name: r.name,
      categoryId: r.category_id,
      target: fromCents(r.target_cents),
      startingAmount: fromCents(r.starting_cents),
      saved: fromCents(saved),
      remaining: fromCents(remaining),
      targetMonth: r.target_month,
      monthsLeft,
      monthlyNeeded: fromCents(Math.ceil(remaining / spread)),
      active: r.active === 1,
    };
  }

  /** Creating a goal also creates (or adopts) a savings category of the same name; money moved there counts toward it. */
  saveGoal(input: { id?: number; name: string; target: number; targetMonth?: string | null; startingAmount?: number; active?: boolean }): Goal {
    const name = cleanName(input.name, "A goal");
    const target = cents(input.target, "A goal target", { allowZero: false });
    if (input.targetMonth && !MONTH_RE.test(input.targetMonth)) throw new UserError(`"${input.targetMonth}" is not a month. Use YYYY-MM.`);
    const starting = input.startingAmount === undefined ? undefined : cents(input.startingAmount, "The amount already saved");

    const id = inTransaction(this.db, () => {
      if (input.id !== undefined) {
        const existing = this.get<{ category_id: number; target_month: string | null }>("SELECT category_id, target_month FROM goals WHERE id = ?", input.id);
        if (!existing) throw new UserError(`There is no goal with id ${input.id}.`);
        const clash = this.get<{ id: number }>("SELECT id FROM categories WHERE name = ? COLLATE NOCASE", name);
        if (clash && clash.id !== existing.category_id) throw new UserError(`A category called "${name}" already exists.`);
        this.run("UPDATE categories SET name = ? WHERE id = ?", name, existing.category_id);
        this.run(
          "UPDATE goals SET name = ?, target_cents = ?, target_month = ?, starting_cents = COALESCE(?, starting_cents), active = COALESCE(?, active) WHERE id = ?",
          name,
          target,
          input.targetMonth === undefined ? existing.target_month : input.targetMonth,
          starting ?? null,
          flag(input.active),
          input.id,
        );
        return input.id;
      }
      const row = this.get<CategoryRow>(`${CATEGORY_SQL} WHERE c.name = ? COLLATE NOCASE`, name);
      let categoryId: number;
      if (row) {
        if (row.goal_id !== null) throw new UserError(`"${row.name}" is already a goal.`);
        if (row.grp !== "savings") throw new UserError(`There is already a ${row.grp} category called "${row.name}". Give the goal another name.`);
        categoryId = row.id;
        this.run("UPDATE categories SET archived = 0 WHERE id = ?", categoryId);
      } else {
        categoryId = this.saveCategory({ name, group: "savings" }).id;
      }
      return Number(
        this.run(
          "INSERT INTO goals (name, target_cents, starting_cents, target_month, category_id, active) VALUES (?, ?, ?, ?, ?, ?)",
          name,
          target,
          starting ?? 0,
          input.targetMonth ?? null,
          categoryId,
          input.active === false ? 0 : 1,
        ).lastInsertRowid,
      );
    });
    return this.listGoals().find((g) => g.id === id)!;
  }

  // ------------------------------------------- deleting setup items

  /** Delete an income source, bill or goal. A goal's savings category stays (with its history) as a plain savings category. */
  deleteSetupItem(kind: "income" | "bill" | "goal", id: number): { deleted: string } {
    const table = { income: "income_sources", bill: "bills", goal: "goals" }[kind];
    const row = this.get<{ name: string }>(`SELECT name FROM ${table} WHERE id = ?`, id);
    if (!row) throw new UserError(`There is no ${kind} with id ${id}.`);
    this.run(`DELETE FROM ${table} WHERE id = ?`, id);
    return { deleted: `${kind} "${row.name}"` };
  }

  requireRow(table: "income_sources" | "bills" | "goals", id: number, what: string): void {
    if (!this.get(`SELECT 1 FROM ${table} WHERE id = ?`, id)) throw new UserError(`There is no ${what} with id ${id}.`);
  }

  // ----------------------------------------------------------- transactions

  listTransactions(
    filter: {
      month?: string;
      from?: string;
      to?: string;
      category?: CategoryRef;
      uncategorized?: boolean;
      search?: string;
      type?: TxType;
      limit?: number;
    } = {},
  ): Transaction[] {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.month) {
      assertMonth(filter.month);
      where.push("t.date >= ? AND t.date < ?");
      params.push(`${filter.month}-01`, `${addMonths(filter.month, 1)}-01`);
    }
    if (filter.from) {
      where.push("t.date >= ?");
      params.push(filter.from);
    }
    if (filter.to) {
      where.push("t.date <= ?");
      params.push(filter.to);
    }
    if (filter.category !== undefined) {
      where.push("t.category_id = ?");
      params.push(this.category(filter.category).id);
    }
    if (filter.uncategorized) where.push("t.category_id IS NULL AND t.type = 'expense'");
    if (filter.search) {
      where.push("(t.payee LIKE ? ESCAPE '\\' OR t.note LIKE ? ESCAPE '\\')");
      const like = `%${filter.search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      params.push(like, like);
    }
    if (filter.type) {
      where.push("t.type = ?");
      params.push(filter.type);
    }
    const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 200), 1), 1000);
    const sql = `${TX_SQL}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY t.date DESC, t.id DESC LIMIT ?`;
    return this.all<TxRow>(sql, ...params, limit).map(toTransaction);
  }

  transaction(id: number): Transaction {
    const row = this.get<TxRow>(`${TX_SQL} WHERE t.id = ?`, id);
    if (!row) throw new UserError(`There is no transaction with id ${id}.`);
    return toTransaction(row);
  }

  normalizeTransaction(input: NewTransaction) {
    const date = input.date ?? this.today();
    if (!isRealDate(date)) throw new UserError(`"${date}" is not a date. Use YYYY-MM-DD.`);
    const type = input.type ?? "expense";
    return {
      date,
      amount_cents: cents(input.amount, "The amount", { allowZero: false }),
      type,
      payee: (input.payee ?? "").trim().slice(0, 200),
      // Income is not budgeted by category.
      category_id: type === "income" || input.category == null ? null : this.category(input.category).id,
      note: (input.note ?? "").trim().slice(0, 500),
    };
  }

  addTransaction(input: NewTransaction): Transaction {
    const t = this.normalizeTransaction(input);
    const { lastInsertRowid } = this.run(
      "INSERT INTO transactions (date, amount_cents, type, payee, category_id, note) VALUES (?, ?, ?, ?, ?, ?)",
      t.date,
      t.amount_cents,
      t.type,
      t.payee,
      t.category_id,
      t.note,
    );
    return this.transaction(Number(lastInsertRowid));
  }

  /** Add many at once; all or nothing. */
  addTransactions(inputs: NewTransaction[]): number {
    return inTransaction(this.db, () => {
      inputs.forEach((input, i) => {
        try {
          this.addTransaction(input);
        } catch (err) {
          if (err instanceof UserError) throw new UserError(`Row ${i + 1}: ${err.message}`);
          throw err;
        }
      });
      return inputs.length;
    });
  }

  updateTransaction(input: { id: number } & Partial<NewTransaction>): Transaction {
    const existing = this.transaction(input.id);
    const t = this.normalizeTransaction({
      date: input.date ?? existing.date,
      amount: input.amount ?? existing.amount,
      type: input.type ?? existing.type,
      payee: input.payee ?? existing.payee,
      category: input.category === undefined ? existing.categoryId : input.category,
      note: input.note ?? existing.note,
    });
    this.run(
      "UPDATE transactions SET date = ?, amount_cents = ?, type = ?, payee = ?, category_id = ?, note = ? WHERE id = ?",
      t.date,
      t.amount_cents,
      t.type,
      t.payee,
      t.category_id,
      t.note,
      input.id,
    );
    return this.transaction(input.id);
  }

  deleteTransaction(id: number): { deleted: Transaction } {
    const deleted = this.transaction(id);
    this.run("DELETE FROM transactions WHERE id = ?", id);
    return { deleted };
  }

  // ----------------------------------------------------------------- months

  monthRow(month: string): MonthRow | undefined {
    return this.get<MonthRow>("SELECT month, income_cents, plan_source, plan_note, updated_at FROM months WHERE month = ?", month);
  }

  /** Expected income in cents: the month's override when set, else the active income sources. */
  expectedIncome(month: string): { expected: number; fromSources: number; override: number | null } {
    const { total } = this.get<{ total: number }>("SELECT COALESCE(SUM(amount_cents), 0) AS total FROM income_sources WHERE active = 1")!;
    const override = this.monthRow(month)?.income_cents ?? null;
    return { expected: override ?? total, fromSources: total, override };
  }

  /** Override one month's expected income (a bonus, unpaid leave). null goes back to the income sources. */
  setMonthIncome(month: string, amount: number | null): MonthOverview {
    assertMonth(month);
    const value = amount === null ? null : cents(amount, "Income");
    this.run(
      "INSERT INTO months (month, income_cents) VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET income_cents = excluded.income_cents",
      month,
      value,
    );
    return this.getOverview(month);
  }

  getOverview(month: string): MonthOverview {
    assertMonth(month);
    const start = `${month}-01`;
    const end = `${addMonths(month, 1)}-01`;
    const income = this.expectedIncome(month);
    const { received } = this.get<{ received: number }>(
      "SELECT COALESCE(SUM(amount_cents), 0) AS received FROM transactions WHERE type = 'income' AND date >= ? AND date < ?",
      start,
      end,
    )!;
    const { uncategorized } = this.get<{ uncategorized: number }>(
      "SELECT COALESCE(SUM(amount_cents), 0) AS uncategorized FROM transactions WHERE type = 'expense' AND category_id IS NULL AND date >= ? AND date < ?",
      start,
      end,
    )!;
    const rows = this.all<CategoryRow & { planned: number; spent: number; bills: number }>(
      `SELECT c.id, c.name, c.grp, c.archived, g.id AS goal_id,
         COALESCE(a.planned_cents, 0) AS planned,
         COALESCE((SELECT SUM(t.amount_cents) FROM transactions t
                   WHERE t.category_id = c.id AND t.type = 'expense' AND t.date >= ? AND t.date < ?), 0) AS spent,
         COALESCE((SELECT SUM(b.amount_cents) FROM bills b WHERE b.category_id = c.id AND b.active = 1), 0) AS bills
       FROM categories c
       LEFT JOIN goals g ON g.category_id = c.id
       LEFT JOIN allocations a ON a.category_id = c.id AND a.month = ?
       ORDER BY c.sort, c.id`,
      start,
      end,
      month,
    ).filter((r) => r.archived === 0 || r.planned > 0 || r.spent > 0);

    const categories: CategoryLine[] = rows.map((r) => ({
      categoryId: r.id,
      name: r.name,
      group: r.grp,
      isGoal: r.goal_id !== null,
      archived: r.archived === 1,
      planned: fromCents(r.planned),
      spent: fromCents(r.spent),
      remaining: fromCents(r.planned - r.spent),
      billTotal: fromCents(r.bills),
    }));

    const planned = rows.reduce((sum, r) => sum + r.planned, 0);
    const spent = rows.reduce((sum, r) => sum + r.spent, 0) + uncategorized;
    const groups = Object.fromEntries(
      GROUPS.map((group) => {
        const inGroup = rows.filter((r) => r.grp === group);
        const groupPlanned = inGroup.reduce((sum, r) => sum + r.planned, 0);
        return [
          group,
          {
            planned: fromCents(groupPlanned),
            spent: fromCents(inGroup.reduce((sum, r) => sum + r.spent, 0)),
            share: income.expected > 0 ? groupPlanned / income.expected : null,
          },
        ];
      }),
    ) as MonthOverview["groups"];

    const isCurrentMonth = month === this.currentMonth();
    const dim = daysInMonth(month);
    const dayOfMonth = isCurrentMonth ? this.now().getDate() : null;
    const daysLeft = dayOfMonth === null ? null : dim - dayOfMonth + 1;
    const leftToSpend = rows
      .filter((r) => (r.grp === "needs" || r.grp === "wants") && r.bills === 0)
      .reduce((sum, r) => sum + Math.max(0, r.planned - r.spent), 0);
    const meta = this.monthRow(month);

    return {
      month,
      currency: this.getSettings().currency,
      income: {
        expected: fromCents(income.expected),
        received: fromCents(received),
        fromSources: fromCents(income.fromSources),
        override: income.override === null ? null : fromCents(income.override),
      },
      planned: fromCents(planned),
      spent: fromCents(spent),
      remaining: fromCents(planned - spent),
      unassigned: fromCents(income.expected - planned),
      uncategorized: fromCents(uncategorized),
      groups,
      categories,
      pace: {
        isCurrentMonth,
        daysInMonth: dim,
        dayOfMonth,
        daysLeft,
        leftToSpend: fromCents(leftToSpend),
        dailyAllowance: daysLeft === null ? null : fromCents(Math.floor(leftToSpend / daysLeft)),
      },
      plan: { source: meta?.plan_source ?? null, note: meta?.plan_note ?? null, updatedAt: meta?.updated_at ?? null },
    };
  }

  /** Set planned amounts. With replace, categories not listed drop to zero. */
  setBudgets(
    month: string,
    items: { category: CategoryRef; amount: number }[],
    opts: { replace?: boolean; source?: PlanSource; note?: string | null } = {},
  ): MonthOverview {
    assertMonth(month);
    const amounts = new Map<number, number>();
    for (const item of items) amounts.set(this.category(item.category).id, cents(item.amount, "A budget amount"));
    inTransaction(this.db, () => {
      if (opts.replace) this.run("DELETE FROM allocations WHERE month = ?", month);
      for (const [categoryId, value] of amounts) {
        this.run(
          "INSERT INTO allocations (month, category_id, planned_cents) VALUES (?, ?, ?) ON CONFLICT (month, category_id) DO UPDATE SET planned_cents = excluded.planned_cents",
          month,
          categoryId,
          value,
        );
      }
      const existing = this.monthRow(month);
      this.run(
        `INSERT INTO months (month, income_cents, plan_source, plan_note, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT (month) DO UPDATE SET plan_source = excluded.plan_source, plan_note = excluded.plan_note, updated_at = excluded.updated_at`,
        month,
        existing?.income_cents ?? null,
        opts.source ?? existing?.plan_source ?? "manual",
        opts.note !== undefined ? opts.note : (existing?.plan_note ?? null),
      );
    });
    return this.getOverview(month);
  }

  /** Average monthly spend per category over the three months before `month`, counting only months with data. Cents. */
  spendingHistory(month: string): Map<number, number> {
    const rows = this.all<{ category_id: number; m: string; total: number }>(
      `SELECT category_id, substr(date, 1, 7) AS m, SUM(amount_cents) AS total FROM transactions
       WHERE type = 'expense' AND category_id IS NOT NULL AND date >= ? AND date < ?
       GROUP BY category_id, m`,
      `${addMonths(month, -3)}-01`,
      `${month}-01`,
    );
    const months = new Set(rows.map((r) => r.m)).size;
    const sums = new Map<number, number>();
    for (const r of rows) sums.set(r.category_id, (sums.get(r.category_id) ?? 0) + r.total);
    return new Map([...sums].map(([id, total]) => [id, Math.round(total / months)]));
  }

  /** Draft a zero-based plan with the built-in planner; apply saves it over the month's current plan. */
  planMonth(month: string, opts: { apply?: boolean } = {}): PlanProposal {
    assertMonth(month);
    const fmt = this.formatter();
    const income = this.expectedIncome(month).expected;
    const categories = this.listCategories();
    const byId = new Map(categories.map((c) => [c.id, c]));
    const warnings: string[] = [];

    const goals = this.all<GoalRow>(`${GOAL_SQL(true)} WHERE g.active = 1 ORDER BY g.id`, `${month}-01`).map((r) => {
      const remaining = Math.max(0, r.target_cents - r.starting_cents - r.contributed);
      let monthsLeft = r.target_month ? monthsBetween(month, r.target_month) + 1 : null;
      if (monthsLeft !== null && monthsLeft <= 0) {
        if (remaining > 0) warnings.push(`${r.name} passed its target month (${r.target_month}), so the plan asks for the rest now. Set a new date to spread it out.`);
        monthsLeft = 1;
      }
      return { categoryId: r.category_id, name: r.name, remaining, monthsLeft };
    });
    const bills = this.all<BillRow>(`${BILL_SQL} WHERE b.active = 1`).map((b) => ({ categoryId: b.category_id, name: b.name, amount: b.amount_cents }));

    const result = planBudget({ income, categories, bills, goals, history: this.spendingHistory(month), fmt });

    const current = new Map(
      this.all<{ category_id: number; planned_cents: number }>("SELECT category_id, planned_cents FROM allocations WHERE month = ?", month).map((r) => [
        r.category_id,
        r.planned_cents,
      ]),
    );
    const lines = result.lines.map((l) => {
      const c = byId.get(l.categoryId)!;
      return { categoryId: c.id, name: c.name, group: c.group, amount: fromCents(l.amount), current: fromCents(current.get(c.id) ?? 0), reason: l.reason };
    });
    const splitCents = Object.fromEntries(GROUPS.map((g) => [g, 0])) as Record<Group, number>;
    for (const l of result.lines) splitCents[byId.get(l.categoryId)!.group] += l.amount;

    if (income > 0) {
      const needs = splitCents.needs / income;
      if (needs > SPLIT_TARGETS.needs + 0.05) warnings.push(`Needs take ${pct(needs)} of income; the 50/30/20 guide suggests about 50%.`);
      const saving = (splitCents.savings + splitCents.debt) / income;
      if (saving < SPLIT_TARGETS.savings - 0.05) warnings.push(`Savings and debt payments get ${pct(saving)} of income; aim for about 20%.`);
    }

    if (opts.apply) {
      this.setBudgets(
        month,
        lines.map((l) => ({ category: l.categoryId, amount: l.amount })),
        { replace: true, source: "auto", note: "Drafted by the built-in planner: bills first, then goals, then your usual spending, with the rest saved." },
      );
    }
    return {
      month,
      income: fromCents(income),
      lines,
      split: Object.fromEntries(GROUPS.map((g) => [g, fromCents(splitCents[g])])) as Record<Group, number>,
      unassigned: fromCents(result.unassigned),
      warnings: [...warnings, ...result.warnings],
      applied: opts.apply === true,
    };
  }

  // --------------------------------------------------------------- insights

  getInsights(month: string): MonthInsights {
    const o = this.getOverview(month);
    const { currency, locale } = this.getSettings();
    const fmtCents = this.formatter();
    const fmt = (amount: number) => fmtCents(toCents(amount));
    const items: Insight[] = [];

    if (o.income.expected === 0) items.push({ kind: "income", tone: "warn", text: "No income is set. Add an income source so the month can be planned." });

    for (const c of o.categories) {
      if (c.planned > 0 && c.spent > c.planned) {
        items.push({ kind: "over", tone: "warn", categoryId: c.categoryId, text: `${c.name} is ${fmt(c.spent - c.planned)} over its ${fmt(c.planned)} budget.` });
      } else if (c.planned === 0 && c.spent > 0 && !c.isGoal) {
        items.push({ kind: "unplanned", tone: "warn", categoryId: c.categoryId, text: `${fmt(c.spent)} went to ${c.name}, which has no budget this month.` });
      }
    }
    if (o.uncategorized > 0) items.push({ kind: "unplanned", tone: "info", text: `${fmt(o.uncategorized)} of spending has no category yet.` });

    if (o.pace.isCurrentMonth && o.pace.dayOfMonth !== null) {
      const elapsed = o.pace.dayOfMonth / o.pace.daysInMonth;
      for (const c of o.categories) {
        if ((c.group !== "needs" && c.group !== "wants") || c.billTotal > 0 || c.planned <= 0 || c.spent > c.planned) continue;
        const used = c.spent / c.planned;
        if (used >= 0.5 && used > elapsed + 0.25) {
          items.push({ kind: "pace", tone: "warn", categoryId: c.categoryId, text: `${c.name} has used ${pct(used)} of its budget with ${pct(1 - elapsed)} of the month to go.` });
        }
      }
      if (o.pace.dailyAllowance !== null && o.planned > 0) {
        const perDay = formatMoney(toCents(o.pace.dailyAllowance), currency, { locale, whole: true });
        items.push({ kind: "pace", tone: "info", text: `About ${perDay} a day is left for flexible spending until the month ends.` });
      }
    }

    if (o.income.expected > 0 && o.unassigned >= 0.01) items.push({ kind: "unassigned", tone: "info", text: `${fmt(o.unassigned)} of this month's income has no job yet.` });
    if (o.unassigned <= -0.01) items.push({ kind: "unassigned", tone: "warn", text: `The plan assigns ${fmt(-o.unassigned)} more than the month's income.` });

    for (const g of this.listGoals()) {
      if (!g.active) continue;
      if (g.remaining === 0) {
        items.push({ kind: "goal", tone: "good", categoryId: g.categoryId, text: `${g.name} is fully funded at ${fmt(g.target)}.` });
        continue;
      }
      const planned = o.categories.find((c) => c.categoryId === g.categoryId)?.planned ?? 0;
      if (g.targetMonth && planned + 0.005 < g.monthlyNeeded) {
        items.push({
          kind: "goal",
          tone: "warn",
          categoryId: g.categoryId,
          text: `${g.name} needs ${fmt(g.monthlyNeeded)} a month to reach ${fmt(g.target)} by ${monthLabel(g.targetMonth, locale)}; ${fmt(planned)} is planned.`,
        });
      }
    }

    const history = this.spendingHistory(month);
    for (const c of o.categories) {
      const average = history.get(c.categoryId);
      const spent = toCents(c.spent);
      if (!average || c.isGoal || spent <= average * 1.25 || spent - average < 1000) continue;
      items.push({
        kind: "trend",
        tone: "info",
        categoryId: c.categoryId,
        text: `${c.name} is ${pct(spent / average - 1)} above your recent monthly average of ${fmtCents(average)}.`,
      });
    }

    const upcomingBills: MonthInsights["upcomingBills"] = [];
    if (o.pace.isCurrentMonth && o.pace.dayOfMonth !== null) {
      const today = o.pace.dayOfMonth;
      for (const b of this.listBills()) {
        const due = Math.min(b.dueDay, o.pace.daysInMonth);
        if (!b.active || due < today || due > today + 7) continue;
        upcomingBills.push({ name: b.name, amount: b.amount, dueDate: `${month}-${pad(due)}`, category: b.category });
        items.push({ kind: "bill", tone: "info", text: `${b.name} (${fmt(b.amount)}) is due ${due === today ? "today" : `on the ${due}${ordinal(due)}`}.` });
      }
    }

    const topSpending = o.categories
      .filter((c) => c.spent > 0 && !c.isGoal)
      .sort((a, b) => b.spent - a.spent)
      .slice(0, 5)
      .map((c) => ({ category: c.name, amount: c.spent }));

    return { month, items, upcomingBills, topSpending };
  }

  // --------------------------------------------------------------- memories

  listMemories(): Memory[] {
    return this.all<{ id: number; text: string; created_at: string }>("SELECT id, text, created_at FROM memories ORDER BY id").map((r) => ({
      id: r.id,
      text: r.text,
      createdAt: r.created_at,
    }));
  }

  /** Save a lasting fact; saving the same text again returns the existing memory. */
  remember(fact: string): Memory {
    const text = fact.trim().replace(/\s+/g, " ");
    if (!text) throw new UserError("There is nothing to remember.");
    if (text.length > 300) throw new UserError("Keep each memory under 300 characters.");
    let id = this.get<{ id: number }>("SELECT id FROM memories WHERE text = ? COLLATE NOCASE", text)?.id;
    if (id === undefined) {
      const { count } = this.get<{ count: number }>("SELECT COUNT(*) AS count FROM memories")!;
      if (count >= MAX_MEMORIES) throw new UserError(`Buddy already remembers ${MAX_MEMORIES} things. Forget some first.`);
      id = Number(this.run("INSERT INTO memories (text) VALUES (?)", text).lastInsertRowid);
    }
    return this.listMemories().find((m) => m.id === id)!;
  }

  forget(id: number): { forgotten: string } {
    const row = this.get<{ text: string }>("SELECT text FROM memories WHERE id = ?", id);
    if (!row) throw new UserError(`There is no memory with id ${id}.`);
    this.run("DELETE FROM memories WHERE id = ?", id);
    return { forgotten: row.text };
  }

  // ------------------------------------------------------------------ setup

  getSetup(): Setup {
    return {
      settings: this.getSettings(),
      incomes: this.listIncomes(),
      bills: this.listBills(),
      goals: this.listGoals(),
      categories: this.listCategories(true),
    };
  }

  /** Everything, for a backup download. Amounts in major units. */
  exportAll() {
    return {
      app: "budget-buddy",
      exportedAt: new Date().toISOString(),
      ...this.getSetup(),
      plans: this.all<{ month: string; category: string; planned_cents: number }>(
        "SELECT a.month, c.name AS category, a.planned_cents FROM allocations a JOIN categories c ON c.id = a.category_id ORDER BY a.month, c.sort",
      ).map((r) => ({ month: r.month, category: r.category, amount: fromCents(r.planned_cents) })),
      months: this.all<MonthRow>("SELECT month, income_cents, plan_source, plan_note, updated_at FROM months ORDER BY month").map((r) => ({
        month: r.month,
        incomeOverride: r.income_cents === null ? null : fromCents(r.income_cents),
        planSource: r.plan_source,
        planNote: r.plan_note,
      })),
      transactions: this.all<TxRow>(`${TX_SQL} ORDER BY t.date, t.id`).map(toTransaction),
      memories: this.listMemories(),
    };
  }

  /** Erase every record and start over with the default categories. */
  eraseAll(): void {
    inTransaction(this.db, () => {
      for (const table of ["transactions", "allocations", "months", "goals", "bills", "income_sources", "conversations", "memories", "settings", "categories"]) {
        this.db.exec(`DELETE FROM ${table}`);
      }
      DEFAULT_CATEGORIES.forEach(([name, group], i) => this.run("INSERT INTO categories (name, grp, sort) VALUES (?, ?, ?)", name, group, i + 1));
    });
  }
}

function ordinal(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return "th";
  return ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
}
