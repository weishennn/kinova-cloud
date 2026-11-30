export interface AutoRecordInstallmentPlanLike {
  id: string;
  name: string;
  category: string;
  currency: string;
  totalPrincipal: number;
  tenureMonths: number;
  annualInterestRate: number;
  monthlyAmount: number;
  totalPayable: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM
  autoRecord: boolean;
  notes?: string;
  tripTag?: string;
}

export interface AutoRecordTransactionLike {
  id?: string;
  date?: string;
  type?: string;
  category?: string;
  description?: string;
  amount?: number;
  notes?: string;
}

export interface AutoRecordedInstallmentEntry {
  id: string;
  planId: string;
  planName: string;
  monthIndex: number;
  totalTenure: number;
  amount: number;
  currency: string;
  date: string;
  month: string;
}

export function sanitizeInstallmentPlanId(planId: string): string {
  return String(planId || '').replace(/[^A-Za-z0-9_-]/g, '_');
}

export function buildInstallmentTransactionId(planId: string, monthIndex: number): string {
  return `tx_inst_${sanitizeInstallmentPlanId(planId)}_${monthIndex}`;
}

/**
 * Computes the due date for a 1-indexed installment occurrence with month-end clamping
 * (e.g., Jan 31 -> Feb 28/29 instead of overflowing into March).
 */
export function computeInstallmentScheduleDate(
  startDate: string,
  monthIndex: number,
  fallbackDate?: string
): { dateStr: string; monthStr: string } {
  const source = /^\d{4}-\d{2}-\d{2}/.test(String(startDate || ''))
    ? String(startDate).slice(0, 10)
    : String(fallbackDate || '2026-01-01').slice(0, 10);

  const [rawY, rawM, rawD] = source.split('-').map(Number);
  const startYear = Number.isFinite(rawY) && rawY > 0 ? rawY : new Date().getFullYear();
  const startMonth = Number.isFinite(rawM) && rawM >= 1 && rawM <= 12 ? rawM - 1 : new Date().getMonth();
  const startDay = Number.isFinite(rawD) && rawD >= 1 && rawD <= 31 ? rawD : 1;

  const targetMonthOffset = startMonth + (Math.max(1, monthIndex) - 1);
  const targetDate = new Date(startYear, targetMonthOffset, startDay);
  const expectedMonth = ((targetMonthOffset % 12) + 12) % 12;
  if (targetDate.getMonth() !== expectedMonth) {
    targetDate.setDate(0);
  }

  const yyyy = targetDate.getFullYear();
  const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
  const dd = String(targetDate.getDate()).padStart(2, '0');
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    monthStr: `${yyyy}-${mm}`,
  };
}

export function formatInstallmentAuditNote(params: {
  monthIndex: number;
  totalTenure: number;
  currency: string;
  totalPayable: number;
  annualInterestRate: number;
  recordedAmount: number;
  userNotes?: string;
}): string {
  const interestNote =
    params.annualInterestRate > 0 ? `${params.annualInterestRate}% p.a. Interest` : '0% Interest EPP';
  const planAudit = `[Installment Plan ${params.monthIndex}/${params.totalTenure}] Total: ${params.currency} ${params.totalPayable.toFixed(2)} | Tenure: ${params.totalTenure} Months | ${interestNote} | Monthly: ${params.currency} ${params.recordedAmount.toFixed(2)}`;
  const trimmedUserNotes = String(params.userNotes || '').trim();
  // Avoid duplicating audit lines when userNotes already carried a prior plan audit tag
  const cleanedUserNotes = trimmedUserNotes
    .split('\n')
    .filter((line) => !/^\[Installment Plan\s+\d+\/\d+\]/i.test(line.trim()))
    .join('\n')
    .trim();
  return cleanedUserNotes ? `${cleanedUserNotes}\n${planAudit}` : planAudit;
}

function extractInstallmentIndex(tx: AutoRecordTransactionLike): number | null {
  const desc = String(tx.description || '');
  const notes = String(tx.notes || '');
  const id = String(tx.id || '');

  const descMatch = desc.match(/\(Installment\s*(\d+)\/(\d+)\)/i);
  if (descMatch) return parseInt(descMatch[1], 10) || null;

  const notesMatch = notes.match(/\[Installment Plan\s*(\d+)\/(\d+)\]/i);
  if (notesMatch) return parseInt(notesMatch[1], 10) || null;

  const idMatch = id.match(/^tx_inst_.*_(\d+)$/);
  if (idMatch) return parseInt(idMatch[1], 10) || null;

  return null;
}

export function doesTransactionBelongToPlan(
  tx: AutoRecordTransactionLike,
  plan: Pick<AutoRecordInstallmentPlanLike, 'id' | 'name'>
): boolean {
  const txId = String(tx.id || '');
  const rawPlanId = String(plan.id || '');
  const sanitizedPlanId = sanitizeInstallmentPlanId(rawPlanId);

  if (
    (rawPlanId && txId.startsWith(`tx_inst_${rawPlanId}_`)) ||
    (sanitizedPlanId && txId.startsWith(`tx_inst_${sanitizedPlanId}_`))
  ) {
    return true;
  }

  const desc = String(tx.description || '');
  const notes = String(tx.notes || '');
  const isInst = /\(installment/i.test(desc) || /\[installment plan/i.test(notes);
  if (!isInst) return false;

  const baseName = desc.replace(/\s*\(installment.*?\)/i, '').trim().toLowerCase();
  const planNameLower = String(plan.name || '').trim().toLowerCase();
  return Boolean(planNameLower && baseName === planNameLower);
}

export interface RunInstallmentAutoRecordDeps {
  plans: AutoRecordInstallmentPlanLike[];
  transactions: AutoRecordTransactionLike[];
  todayStr: string;
  addRow: (sheetName: string, rowData: Record<string, unknown>) => Promise<unknown>;
  isTombstoned?: (id: string) => boolean;
  onRowAdded?: (sheetName: string, rowData: Record<string, unknown>) => void;
  onRecordSuccess?: (planName: string, monthIndex: number, amount: number) => void;
}

export async function runInstallmentAutoRecord(
  deps: RunInstallmentAutoRecordDeps
): Promise<AutoRecordedInstallmentEntry[]> {
  const { plans, transactions, todayStr, addRow, isTombstoned, onRowAdded, onRecordSuccess } = deps;
  if (!Array.isArray(plans) || plans.length === 0) return [];

  const recorded: AutoRecordedInstallmentEntry[] = [];

  for (const plan of plans) {
    if (!plan.autoRecord) continue;
    const tenure = Math.max(1, Math.round(Number(plan.tenureMonths) || 1));
    const planId = plan.id || plan.name;

    const matchingTxs = transactions.filter((tx) => doesTransactionBelongToPlan(tx, plan));
    const paidIndices = new Set<number>();

    for (const tx of matchingTxs) {
      const idx = extractInstallmentIndex(tx);
      if (idx && idx >= 1 && idx <= tenure) {
        paidIndices.add(idx);
      }
    }

    const roundedMonthly = Number((Number(plan.monthlyAmount) || 0).toFixed(2));
    const totalPayable = Number(plan.totalPayable) || roundedMonthly * tenure;

    for (let monthIndex = 1; monthIndex <= tenure; monthIndex++) {
      if (paidIndices.has(monthIndex)) continue;

      const { dateStr, monthStr } = computeInstallmentScheduleDate(
        plan.startDate,
        monthIndex,
        todayStr
      );

      // Only record installments whose scheduled due date has arrived (today or past).
      if (dateStr > todayStr) continue;

      const alreadyByDateAndLabel = matchingTxs.some(
        (tx) =>
          Boolean(tx.date && tx.date.startsWith(monthStr)) &&
          Boolean(tx.description?.includes(`Installment ${monthIndex}/${tenure}`))
      );
      if (alreadyByDateAndLabel) {
        paidIndices.add(monthIndex);
        continue;
      }

      const txId = buildInstallmentTransactionId(planId, monthIndex);
      if (isTombstoned?.(txId)) {
        continue;
      }

      const recordedAmount =
        monthIndex === tenure
          ? Number((totalPayable - roundedMonthly * (tenure - 1)).toFixed(2))
          : roundedMonthly;
      const safeAmount = Math.max(0, recordedAmount);
      const desc = `${plan.name.trim() || 'Installment'} (Installment ${monthIndex}/${tenure})`;
      const fullNotes = formatInstallmentAuditNote({
        monthIndex,
        totalTenure: tenure,
        currency: plan.currency || 'MYR',
        totalPayable,
        annualInterestRate: Number(plan.annualInterestRate) || 0,
        recordedAmount: safeAmount,
        userNotes: plan.notes,
      });

      const rowData: Record<string, unknown> = {
        Id: txId,
        id: txId,
        Date: dateStr,
        date: dateStr,
        Type: 'Expense',
        type: 'expense',
        Category: plan.category || 'Shopping',
        category: plan.category || 'Shopping',
        SubCategory: '',
        subCategory: '',
        Description: desc,
        description: desc,
        Amount: safeAmount,
        amount: safeAmount,
        Currency: plan.currency || 'MYR',
        currency: plan.currency || 'MYR',
        TripTag: plan.tripTag || '',
        tripTag: plan.tripTag || '',
        ReceiptUrl: '',
        receiptUrl: '',
        Notes: fullNotes,
        notes: fullNotes,
        _month: monthStr,
        _rowIndex: 2,
      };

      try {
        await addRow(monthStr, rowData);
        paidIndices.add(monthIndex);
        onRowAdded?.(monthStr, rowData);
        onRecordSuccess?.(plan.name, monthIndex, safeAmount);
        recorded.push({
          id: txId,
          planId,
          planName: plan.name,
          monthIndex,
          totalTenure: tenure,
          amount: safeAmount,
          currency: plan.currency || 'MYR',
          date: dateStr,
          month: monthStr,
        });
      } catch (err) {
        console.warn(`[Installment] Auto-record failed for ${plan.name} Month ${monthIndex}:`, err);
      }
    }
  }

  return recorded;
}
