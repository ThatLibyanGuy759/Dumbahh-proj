import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, LayoutGrid, Printer, RefreshCw } from "lucide-react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import WorkbookActions from "@/components/WorkbookActions";
import { reportsApi } from "@/lib/api";
import { AssignmentScopeBanner, useAssignmentScope } from "@/lib/assignmentScope";
import { formatCurrency } from "@/lib/utils";
import type { BalanceSheetData, IncomeStatementData, TrialBalanceData } from "@/types";

interface WorksheetData {
  trialBalance: TrialBalanceData;
  incomeStatement: IncomeStatementData;
  balanceSheet: BalanceSheetData;
}

interface WorksheetColumns {
  trialDebit: number;
  trialCredit: number;
  incomeDebit: number;
  incomeCredit: number;
  balanceDebit: number;
  balanceCredit: number;
}

function sum(values: number[]) {
  return Math.round(values.reduce((total, value) => total + value, 0) * 100) / 100;
}

function amountCell(value: number) {
  return value > 0 ? formatCurrency(value) : "";
}

export default function WorksheetPage() {
  const { assignmentId, assignment } = useAssignmentScope();
  const [data, setData] = useState<WorksheetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [companyName, setCompanyName] = useState<string | null>(null);
  const [reportingPeriod, setReportingPeriod] = useState("For the year ended November 30, 2025");
  const [hideUnused, setHideUnused] = useState(true);

  const loadWorksheet = useCallback(async () => {
    try {
      const [trialBalance, incomeStatement, balanceSheet] = await Promise.all([
        reportsApi.generateTrialBalance(assignmentId, hideUnused),
        reportsApi.generateIncomeStatement(assignmentId, hideUnused),
        reportsApi.generateBalanceSheet(assignmentId, hideUnused),
      ]);
      setData({ trialBalance, incomeStatement, balanceSheet });
      setError("");
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : "The worksheet could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [assignmentId, hideUnused]);

  useEffect(() => {
    loadWorksheet();
  }, [loadWorksheet]);

  const displayCompanyName = companyName ?? assignment?.name ?? "LedgerLab";

  const accountColumns = (data?.trialBalance.accounts ?? []).map((account): WorksheetColumns => {
    const trialDebit = account.debit;
    const trialCredit = account.credit;
    const isIncomeAccount = account.account_type === "revenue" || account.account_type === "expense";
    return {
      trialDebit,
      trialCredit,
      incomeDebit: isIncomeAccount ? trialDebit : 0,
      incomeCredit: isIncomeAccount ? trialCredit : 0,
      balanceDebit: isIncomeAccount ? 0 : trialDebit,
      balanceCredit: isIncomeAccount ? 0 : trialCredit,
    };
  });

  const totals = {
    trialDebit: sum(accountColumns.map((row) => row.trialDebit)),
    trialCredit: sum(accountColumns.map((row) => row.trialCredit)),
    incomeDebit: sum(accountColumns.map((row) => row.incomeDebit)),
    incomeCredit: sum(accountColumns.map((row) => row.incomeCredit)),
    balanceDebit: sum(accountColumns.map((row) => row.balanceDebit)),
    balanceCredit: sum(accountColumns.map((row) => row.balanceCredit)),
  };
  const netIncome = data?.incomeStatement.net_income ?? 0;
  const reportsAgree =
    !!data && Math.abs(data.incomeStatement.net_income - data.balanceSheet.net_income) < 0.01;
  const netIncomeDebit = netIncome > 0 ? netIncome : 0;
  const netIncomeCredit = netIncome < 0 ? Math.abs(netIncome) : 0;
  const finalIncomeDebit = sum([totals.incomeDebit, netIncomeDebit]);
  const finalIncomeCredit = sum([totals.incomeCredit, netIncomeCredit]);
  const finalBalanceDebit = sum([totals.balanceDebit, netIncomeCredit]);
  const finalBalanceCredit = sum([totals.balanceCredit, netIncomeDebit]);
  const worksheetBalanced =
    reportsAgree &&
    Math.abs(finalIncomeDebit - finalIncomeCredit) < 0.01 &&
    Math.abs(finalBalanceDebit - finalBalanceCredit) < 0.01;

  const exportPDF = () => {
    if (!data) return;
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(15);
    doc.text(displayCompanyName, 148.5, 13, { align: "center" });
    doc.setFontSize(12);
    doc.text("Worksheet", 148.5, 20, { align: "center" });
    doc.setFontSize(9);
    doc.text(reportingPeriod, 148.5, 26, { align: "center" });

    const body = data.trialBalance.accounts.map((account, index) => {
      const columns = accountColumns[index];
      return [
        String(index + 1),
        account.account_name,
        account.account_code,
        amountCell(columns.trialDebit),
        amountCell(columns.trialCredit),
        amountCell(columns.incomeDebit),
        amountCell(columns.incomeCredit),
        amountCell(columns.balanceDebit),
        amountCell(columns.balanceCredit),
      ];
    });
    body.push([
      "",
      "Net Income",
      "",
      "",
      "",
      amountCell(netIncomeDebit),
      amountCell(netIncomeCredit),
      amountCell(netIncomeCredit),
      amountCell(netIncomeDebit),
    ]);
    body.push([
      "",
      "Worksheet totals",
      "",
      amountCell(totals.trialDebit),
      amountCell(totals.trialCredit),
      amountCell(finalIncomeDebit),
      amountCell(finalIncomeCredit),
      amountCell(finalBalanceDebit),
      amountCell(finalBalanceCredit),
    ]);

    autoTable(doc, {
      startY: 31,
      head: [
        [
          { content: "#", rowSpan: 2 },
          { content: "Account Title", rowSpan: 2 },
          { content: "Acc. No.", rowSpan: 2 },
          { content: "Trial Balance", colSpan: 2 },
          { content: "Income Statement", colSpan: 2 },
          { content: "Balance Sheet", colSpan: 2 },
        ],
        ["Debit", "Credit", "Debit", "Credit", "Debit", "Credit"],
      ],
      body,
      theme: "grid",
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [191, 219, 254], textColor: [15, 23, 42], halign: "center" },
      columnStyles: {
        0: { cellWidth: 8, halign: "center" },
        1: { cellWidth: 58 },
        2: { cellWidth: 17 },
        3: { cellWidth: 31, halign: "right" },
        4: { cellWidth: 31, halign: "right" },
        5: { cellWidth: 31, halign: "right" },
        6: { cellWidth: 31, halign: "right" },
        7: { cellWidth: 31, halign: "right" },
        8: { cellWidth: 31, halign: "right" },
      },
    });
    doc.save(`${displayCompanyName.replace(/\s+/g, "_")}_Worksheet.pdf`);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-6 lg:p-8">
      <AssignmentScopeBanner />

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center no-print">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <LayoutGrid className="h-6 w-6 text-blue-600" />
            Accounting Worksheet
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Carry trial balance accounts into the income statement and balance sheet columns.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <WorkbookActions sheet="Worksheet" />
          <button
            onClick={() => {
              setLoading(true);
              loadWorksheet();
            }}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-wait disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
          <button
            onClick={exportPDF}
            disabled={!data || loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Download className="h-4 w-4" /> Export PDF
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-xs font-medium text-gray-700 transition hover:bg-gray-50"
          >
            <Printer className="h-4 w-4" /> Print
          </button>
        </div>
      </div>

      <div className="no-print grid grid-cols-1 items-end gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-2xs sm:grid-cols-3">
        <label className="block text-xs font-medium text-gray-700">
          Company / Entity Name
          <input
            value={displayCompanyName}
            onChange={(event) => setCompanyName(event.target.value)}
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs outline-none focus:ring-1 focus:ring-blue-500"
          />
        </label>
        <label className="block text-xs font-medium text-gray-700">
          Reporting Period
          <input
            value={reportingPeriod}
            onChange={(event) => setReportingPeriod(event.target.value)}
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-1.5 text-xs outline-none focus:ring-1 focus:ring-blue-500"
          />
        </label>
        <label className="flex cursor-pointer items-center gap-2 pb-2 text-xs font-medium text-gray-700">
          <input
            type="checkbox"
            checked={hideUnused}
            onChange={(event) => {
              setLoading(true);
              setHideUnused(event.target.checked);
            }}
            className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
          />
          Exclude unused accounts
        </label>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Unable to load the worksheet: {error}</span>
        </div>
      )}

      <section className="worksheet-print overflow-hidden rounded-xl border border-gray-300 bg-white shadow-sm">
        <header className="border-b border-gray-400 bg-blue-100 px-4 py-4 text-center">
          <h2 className="text-lg font-bold tracking-wide text-gray-900">{displayCompanyName}</h2>
          <h3 className="text-sm font-semibold text-gray-800">Worksheet</h3>
          <p className="text-xs text-gray-700">{reportingPeriod}</p>
        </header>

        {data && (
          <div
            className={`flex items-center gap-2 border-b px-4 py-2 text-xs font-semibold ${
              worksheetBalanced
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            {worksheetBalanced ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            {worksheetBalanced
              ? "Worksheet columns balance."
              : reportsAgree
                ? "Worksheet columns do not balance; review the account balances and generated reports."
                : "The income statement and balance sheet report different net income values."}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] border-collapse text-xs">
            <thead>
              <tr className="bg-blue-100 text-gray-800">
                <th rowSpan={2} className="w-10 border border-gray-400 px-2 py-2 text-center font-semibold">#</th>
                <th rowSpan={2} className="min-w-52 border border-gray-400 px-3 py-2 text-left font-semibold">Account Title</th>
                <th rowSpan={2} className="w-20 border border-gray-400 px-2 py-2 text-center font-semibold">Acc. No.</th>
                <th colSpan={2} className="border border-gray-400 px-2 py-2 text-center font-semibold">Trial Balance</th>
                <th colSpan={2} className="border border-gray-400 px-2 py-2 text-center font-semibold">Income Statement</th>
                <th colSpan={2} className="border border-gray-400 px-2 py-2 text-center font-semibold">Balance Sheet</th>
              </tr>
              <tr className="bg-blue-50 text-gray-700">
                {["Debit", "Credit", "Debit", "Credit", "Debit", "Credit"].map((heading, index) => (
                  <th key={`${heading}-${index}`} className="w-32 border border-gray-400 px-2 py-1.5 text-right font-medium">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="border border-gray-300 px-4 py-10 text-center text-gray-500">
                    Loading worksheet…
                  </td>
                </tr>
              ) : !data || data.trialBalance.accounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="border border-gray-300 px-4 py-10 text-center text-gray-500">
                    No account balances are available for this worksheet.
                  </td>
                </tr>
              ) : (
                <>
                  {data.trialBalance.accounts.map((account, index) => {
                    const columns = accountColumns[index];
                    return (
                      <tr key={account.account_code} className="text-gray-800 hover:bg-blue-50/40">
                        <td className="border border-gray-300 px-2 py-1.5 text-center text-gray-500">{index + 1}</td>
                        <td className="border border-gray-300 px-3 py-1.5">{account.account_name}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-center font-mono">{account.account_code}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-right font-mono">{amountCell(columns.trialDebit)}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-right font-mono">{amountCell(columns.trialCredit)}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-right font-mono">{amountCell(columns.incomeDebit)}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-right font-mono">{amountCell(columns.incomeCredit)}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-right font-mono">{amountCell(columns.balanceDebit)}</td>
                        <td className="border border-gray-300 px-2 py-1.5 text-right font-mono">{amountCell(columns.balanceCredit)}</td>
                      </tr>
                    );
                  })}
                  <tr className="bg-gray-50 font-semibold text-gray-900">
                    <td colSpan={3} className="border border-gray-400 px-3 py-2 text-right">Unadjusted totals</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(totals.trialDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(totals.trialCredit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(totals.incomeDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(totals.incomeCredit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(totals.balanceDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(totals.balanceCredit)}</td>
                  </tr>
                  <tr className="bg-blue-50/70 font-medium text-gray-900">
                    <td colSpan={3} className="border border-gray-400 px-3 py-2 text-right">Net income</td>
                    <td className="border border-gray-400 px-2 py-2" />
                    <td className="border border-gray-400 px-2 py-2" />
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(netIncomeDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(netIncomeCredit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(netIncomeCredit)}</td>
                    <td className="border border-gray-400 px-2 py-2 text-right font-mono">{amountCell(netIncomeDebit)}</td>
                  </tr>
                  <tr className="border-t-2 border-double border-gray-700 bg-blue-100 font-bold text-gray-900">
                    <td colSpan={3} className="border border-gray-400 px-3 py-2.5 text-right">Final totals</td>
                    <td className="border border-gray-400 px-2 py-2.5 text-right font-mono">{amountCell(totals.trialDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2.5 text-right font-mono">{amountCell(totals.trialCredit)}</td>
                    <td className="border border-gray-400 px-2 py-2.5 text-right font-mono">{amountCell(finalIncomeDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2.5 text-right font-mono">{amountCell(finalIncomeCredit)}</td>
                    <td className="border border-gray-400 px-2 py-2.5 text-right font-mono">{amountCell(finalBalanceDebit)}</td>
                    <td className="border border-gray-400 px-2 py-2.5 text-right font-mono">{amountCell(finalBalanceCredit)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
