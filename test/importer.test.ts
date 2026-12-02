import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount, parseCsv } from "../src/server/importer.ts";
import { UserError } from "../src/server/budget.ts";

const dates = (csv: string, locale?: string) => parseCsv(csv, locale).rows.map((r) => r.date);

test("DD/MM vs MM/DD is decided from the data, then from the locale", () => {
  const dmy = parseCsv("Date,Description,Amount\n13/02/2026,A,-1\n02/03/2026,B,-2\n", "en-US");
  assert.deepEqual(dmy.rows.map((r) => r.date), ["2026-02-13", "2026-03-02"]);
  assert.equal(dmy.dateFormat, "DD/MM/YYYY");

  const mdy = parseCsv("Date,Description,Amount\n02/13/2026,A,-1\n03/02/2026,B,-2\n", "en-IN");
  assert.deepEqual(mdy.rows.map((r) => r.date), ["2026-02-13", "2026-03-02"]);
  assert.equal(mdy.dateFormat, "MM/DD/YYYY");

  const ambiguous = "Date,Description,Amount\n03/04/2026,A,-1\n";
  assert.deepEqual(dates(ambiguous, "en-US"), ["2026-03-04"]);
  assert.deepEqual(dates(ambiguous, "en-IN"), ["2026-04-03"]);
  assert.deepEqual(dates(ambiguous, "en-GB"), ["2026-04-03"]);
});

test("other date formats", () => {
  const csv = ["Date,Description,Amount", "2026-12-02,A,-1", "02-12-2026,B,-1", "02.12.2026,C,-1", "02 Dec 2026,D,-1", '"Dec 2, 2026",E,-1', "2026-12-02 14:30:00,F,-1"].join("\n");
  assert.deepEqual(dates(csv, "en-GB"), Array(6).fill("2026-12-02"));
  assert.equal(parseCsv("Date,Description,Amount\n2026-12-02,A,-1").dateFormat, "YYYY-MM-DD");
  assert.equal(parseCsv("Date,Description,Amount\n02 Dec 2026,A,-1").dateFormat, "DD MMM YYYY");
  assert.equal(parseCsv("Date,Description,Amount\n\"Dec 2, 2026\",A,-1").dateFormat, "MMM D, YYYY");
  assert.equal(parseCsv("Date,Description,Amount\n02.12.2026,A,-1", "en-GB").dateFormat, "DD.MM.YYYY");
});

test("debit and credit columns", () => {
  const csv = "Transaction Date;Narration;Withdrawal;Deposit;Balance\n01/12/2026;Rent;25000.00;;55000\n02/12/2026;Salary;;80,000.00;135000\n03/12/2026;Nothing;;;135000\n";
  const r = parseCsv(csv, "en-IN");
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.rows.map((x) => [x.date, x.payee, x.amount, x.type]), [
    ["2026-12-01", "Rent", 25000, "expense"],
    ["2026-12-02", "Salary", 80000, "income"],
  ]);
});

test("quoted fields: commas, doubled quotes, newlines, CRLF, BOM", () => {
  const csv = '﻿Date,Payee,Amount,Category,Note\r\n2026-12-01,"Smith, Jones & Co",-45.50,Shopping,"line one\nline two"\r\n2026-12-02,"The ""Best"" Cafe",-9,,\r\n';
  const r = parseCsv(csv);
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], { date: "2026-12-01", amount: 45.5, type: "expense", payee: "Smith, Jones & Co", category: "Shopping", note: "line one\nline two" });
  assert.equal(r.rows[1]!.payee, 'The "Best" Cafe');
});

test("delimiters: semicolon and tab", () => {
  assert.equal(parseCsv("Date;Details;Amount\n2026-12-01;Shop;-1,5\n").rows[0]!.amount, 1.5);
  assert.equal(parseCsv("Date\tDescription\tAmount\n2026-12-01\tShop\t-7\n").rows[0]!.amount, 7);
});

test("single amount column: sign decides, but an all-positive statement is all expenses", () => {
  const mixed = parseCsv("Date,Description,Amount\n2026-12-01,Shop,-10\n2026-12-02,Pay,500\n");
  assert.deepEqual(mixed.rows.map((r) => r.type), ["expense", "income"]);
  const positive = parseCsv("Date,Description,Amount\n2026-12-01,Shop,10\n2026-12-02,Cafe,5\n");
  assert.deepEqual(positive.rows.map((r) => r.type), ["expense", "expense"]);
});

test("amount formats", () => {
  const cases: [string, number | null][] = [
    ["$1,234.50", 1234.5],
    ["-₹1,00,000.00", -100000],
    ["(45.00)", -45],
    ["45.00-", -45],
    ["1.234,56", 1234.56],
    ["12,50", 12.5],
    ["2,500 DR", -2500],
    ["2,500 CR", 2500],
    ["EUR 9.99", 9.99],
    ["abc", null],
    ["", null],
  ];
  for (const [text, expected] of cases) assert.equal(parseAmount(text), expected, text);
});

test("CR/DR suffixes override the all-positive rule", () => {
  const r = parseCsv("Date,Description,Amount\n2026-12-01,Shop,100 DR\n2026-12-02,Pay,900 CR\n");
  assert.deepEqual(r.rows.map((x) => x.type), ["expense", "income"]);
});

test("preamble before the header is skipped; missing columns and limits give clear errors", () => {
  const r = parseCsv("Account statement,,\nPeriod,Dec 2026,\nDate,Description,Amount\n2026-12-01,Shop,-1\n");
  assert.equal(r.rows.length, 1);
  assert.throws(() => parseCsv("foo,bar\n1,2"), UserError);
  assert.throws(() => parseCsv("x".repeat(2 * 1024 * 1024 + 1)), /2 MB/);
  const many = "Date,Description,Amount\n" + "2026-12-01,A,-1\n".repeat(5001);
  assert.throws(() => parseCsv(many), /5000/);
  assert.equal(parseCsv("Date,Description,Amount\n" + "2026-12-01,A,-1\n".repeat(5000)).rows.length, 5000);
});
