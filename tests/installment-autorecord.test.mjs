import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  buildInstallmentTransactionId,
  computeInstallmentScheduleDate,
  runInstallmentAutoRecord,
} from '../src/lib/installment-autorecord.ts';

function samplePlan(overrides = {}) {
  return {
    id: 'plan_macbook_1',
    name: 'MacBook Pro',
    category: 'Shopping',
    currency: 'MYR',
    totalPrincipal: 3600,
    tenureMonths: 12,
    annualInterestRate: 0,
    monthlyAmount: 300,
    totalPayable: 3600,
    startDate: '2026-09-30',
    endDate: '2027-08',
    autoRecord: true,
    ...overrides,
  };
}

test('computeInstallmentScheduleDate clamps month-end dates like Jan 31 -> Feb 28 cleanly', () => {
  assert.deepEqual(computeInstallmentScheduleDate('2026-01-31', 1), {
    dateStr: '2026-01-31',
    monthStr: '2026-01',
  });
  assert.deepEqual(computeInstallmentScheduleDate('2026-01-31', 2), {
    dateStr: '2026-02-28',
    monthStr: '2026-02',
  });
  assert.deepEqual(computeInstallmentScheduleDate('2026-01-31', 3), {
    dateStr: '2026-03-31',
    monthStr: '2026-03',
  });
});

test('runInstallmentAutoRecord catches up all due unpaid months without duplicating paid or future months', async () => {
  const plan = samplePlan({ startDate: '2026-09-30', tenureMonths: 4, totalPayable: 1200, monthlyAmount: 300 });
  const existingTxs = [
    {
      id: buildInstallmentTransactionId(plan.id, 1),
      date: '2026-09-30',
      description: 'MacBook Pro (Installment 1/4)',
      amount: 300,
    },
  ];
  const writes = [];

  const recorded = await runInstallmentAutoRecord({
    plans: [plan],
    transactions: existingTxs,
    todayStr: '2026-11-30',
    addRow: async (sheet, rowData) => {
      writes.push({ sheet, rowData });
    },
  });

  // Month 1 already paid, Month 2 (2026-10-30) & Month 3 (2026-11-30) are due, Month 4 (2026-12-30) is future
  assert.equal(recorded.length, 2);
  assert.deepEqual(
    recorded.map((r) => [r.monthIndex, r.date, r.id]),
    [
      [2, '2026-10-30', 'tx_inst_plan_macbook_1_2'],
      [3, '2026-11-30', 'tx_inst_plan_macbook_1_3'],
    ]
  );
  assert.equal(writes.length, 2);
  assert.equal(writes[0].sheet, '2026-10');
  assert.equal(writes[1].sheet, '2026-11');
});

test('runInstallmentAutoRecord respects tombstoned months and autoRecord=false', async () => {
  const planA = samplePlan({ id: 'p_a', startDate: '2026-10-15', tenureMonths: 3, totalPayable: 900 });
  const planB = samplePlan({ id: 'p_b', name: 'Disabled Plan', autoRecord: false, startDate: '2026-10-01' });
  const tombstoned = new Set([buildInstallmentTransactionId('p_a', 1)]);
  const writes = [];

  const recorded = await runInstallmentAutoRecord({
    plans: [planA, planB],
    transactions: [],
    todayStr: '2026-11-30',
    isTombstoned: (id) => tombstoned.has(id),
    addRow: async (sheet, rowData) => writes.push({ sheet, rowData }),
  });

  // p_a Month 1 is tombstoned (must NOT resurrect), Month 2 (2026-11-15) records, p_b skipped
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].planId, 'p_a');
  assert.equal(recorded[0].monthIndex, 2);
  assert.equal(writes.length, 1);
});

test('RecordPaymentModal defaults installment autoRecord to true and AppShell mounts AutoRecordScheduler', async () => {
  const modalSrc = await readFile(
    new URL('../src/components/shared/record-modal.tsx', import.meta.url),
    'utf8'
  );
  const shellSrc = await readFile(
    new URL('../src/components/shared/app-shell.tsx', import.meta.url),
    'utf8'
  );
  const schedulerSrc = await readFile(
    new URL('../src/components/shared/auto-record-scheduler.tsx', import.meta.url),
    'utf8'
  );

  assert.ok(modalSrc.includes('useState(true)') && modalSrc.includes('autoRecord: installmentAutoRecord'));
  assert.ok(!modalSrc.includes('autoRecord: false,'));
  assert.ok(shellSrc.includes('<AutoRecordScheduler />'));
  assert.ok(schedulerSrc.includes('checkAndAutoRecordInstallments('));
  assert.ok(schedulerSrc.includes('checkAndAutoRecordCommitments('));
});
