const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const LOAN_COLORS = [
  "#2563eb", // blue
  "#7c3aed", // violet
  "#059669", // emerald
  "#d97706", // amber
  "#e11d48", // rose
  "#0891b2", // cyan
  "#4f46e5", // indigo
  "#65a30d", // lime
];

export function formatCurrency(value: number, decimals = 2): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatCompactCurrency(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `$${(value / 1000).toFixed(1)}k`;
  }
  return formatCurrency(value, 0);
}

export function formatMonthLabel(ym: string | null | undefined): string {
  if (!ym) return "N/A";
  const parts = ym.split("-");
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const monthIdx = parseInt(parts[1], 10) - 1;
  const mName = MONTH_NAMES[monthIdx] ?? parts[1];
  return `${mName} ${year}`;
}

export function formatShortMonth(monthNum: number): string {
  return MONTH_NAMES[monthNum - 1] ?? String(monthNum);
}

export function statusLabel(status: string): string {
  switch (status) {
    case "in_school":
      return "In School";
    case "grace":
      return "Grace Period";
    case "deferment":
      return "Deferment";
    case "repayment":
      return "Repayment";
    case "paid_off":
      return "Paid Off";
    default:
      return status;
  }
}
