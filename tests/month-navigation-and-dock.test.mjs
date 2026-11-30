import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Monolith Dock & Header: MobileDock has Home, Pulse, Budget, Invest and quick sheet routes; AppHeader covers desktop nav', () => {
  const mobileDockPath = path.resolve('src/components/monolith/mobile-dock.tsx');
  const appHeaderPath = path.resolve('src/components/shared/app-header.tsx');
  const dockContent = fs.readFileSync(mobileDockPath, 'utf8');
  const headerContent = fs.readFileSync(appHeaderPath, 'utf8');

  assert.match(dockContent, /href: '\/'.*label: 'Home'/);
  assert.match(dockContent, /href: '\/analytics'.*label: 'Pulse'/);
  assert.match(dockContent, /href: '\/budget'.*label: 'Budget'/);
  assert.match(dockContent, /href: '\/investments'.*label: 'Invest'/);
  assert.match(dockContent, /href: '\/transactions'/);
  assert.match(dockContent, /href: '\/invoices'/);
  assert.match(dockContent, /href: '\/trips'/);
  assert.match(dockContent, /href: '\/settings'/);

  assert.match(headerContent, /label: 'Home'.*href: '\/'/);
  assert.match(headerContent, /label: 'Flow'.*href: '\/transactions'/);
  assert.match(headerContent, /label: 'Budget'.*href: '\/budget'/);
  assert.match(headerContent, /label: 'Invest'.*href: '\/investments'/);
  assert.match(headerContent, /label: 'Pulse'.*href: '\/analytics'/);
});

test('MonthRibbon: Uses buildPeriodCatalog months & orderedYears across cockpit, budget, analytics, and transactions', () => {
  const ribbonPath = path.resolve('src/components/monolith/month-ribbon.tsx');
  const ribbonContent = fs.readFileSync(ribbonPath, 'utf8');
  assert.match(ribbonContent, /const \{ months, orderedYears \} = useMemo/);
  assert.doesNotMatch(ribbonContent, /orderedMonths/);

  for (const relPath of [
    'src/components/money-cockpit/cashflow-cockpit.tsx',
    'src/app/(dashboard)/budget/page.tsx',
    'src/app/(dashboard)/analytics/page.tsx',
    'src/app/(dashboard)/transactions/page.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(relPath), 'utf8');
    assert.match(content, /<MonthRibbon/, `${relPath} mounts MonthRibbon`);
  }
});

test('Investments: Scan Moomoo is removed, only Sync Moomoo & Full re-sync remain', () => {
  const invFilePath = path.resolve('src/app/(dashboard)/investments/page.tsx');
  const content = fs.readFileSync(invFilePath, 'utf8');

  assert.doesNotMatch(content, /Scan Moomoo/);
  assert.doesNotMatch(content, /Auto-Fill from Moomoo/);
  assert.doesNotMatch(content, /handleScanTradeFile/);
  assert.doesNotMatch(content, /isScanningTrade/);

  assert.match(content, /Sync Moomoo/);
  assert.match(content, /Full re-sync/);
  assert.match(content, /handleSyncMoomoo/);
});

test('Month Navigation Stepper Logic: Stepping back twice from 2026-11 lands on 2026-09', () => {
  function stepPeriod(selectedMonth, currentMonth, direction) {
    if (selectedMonth === 'all') {
      if (direction === -1) {
        const [year, month] = currentMonth.split('-').map(Number);
        const prev = new Date(year, month - 2, 1);
        return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
      }
      return currentMonth;
    }
    if (selectedMonth.startsWith('year-')) {
      const year = Number(selectedMonth.slice(5)) + direction;
      return `year-${year}`;
    }
    const [year, month] = selectedMonth.split('-').map(Number);
    if (!year || !month || Number.isNaN(year) || Number.isNaN(month)) {
      return currentMonth;
    }
    const next = new Date(year, month - 1 + direction, 1);
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
  }

  const currentMonth = '2026-11';
  let month = currentMonth;

  month = stepPeriod(month, currentMonth, -1);
  assert.equal(month, '2026-10', 'First tap goes to October');

  month = stepPeriod(month, currentMonth, -1);
  assert.equal(month, '2026-09', 'Second tap goes to September');

  month = stepPeriod(month, currentMonth, 1);
  assert.equal(month, '2026-10', 'Tap forward goes to October');
  month = stepPeriod(month, currentMonth, 1);
  assert.equal(month, '2026-11', 'Second tap forward returns to November');

  assert.equal(stepPeriod('all', currentMonth, -1), '2026-10', 'Tap from all with -1 goes to previous month');
  assert.equal(stepPeriod('all', currentMonth, 1), '2026-11', 'Tap from all with +1 goes to current month');
});
