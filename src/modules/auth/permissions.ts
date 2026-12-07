import { PermissionDenied } from "@/modules/common/errors";

/**
 * Every server-side finance operation calls requirePermission(). Hiding buttons in the UI is never enough (spec §33).
 */
export const PERMISSIONS = {
  "dashboard.home": "View home dashboard",
  "dashboard.finance": "View finance dashboard",
  "student.read": "View students",
  "student.write": "Create/edit students and guardians",
  "student.import": "Bulk import students / opening balances",
  "import.approve": "Approve and post a bulk import (fee assessment, discounts, opening balances)",
  "academic_year.manage": "Manage academic years and grades",
  "fee.schedule.manage": "Create fee schedule versions",
  "fee.schedule.approve": "Activate fee schedule versions",
  "fee.assess": "Create and post student fee assessments",
  "fee.adjustment.request": "Request discounts / scholarships / fee changes",
  "fee.adjustment.approve": "Approve discounts / scholarships / fee changes",
  "fee.installment.manage": "Set agreed due dates",
  "payment.create": "Record payments",
  "payment.confirm": "Verify and confirm payments",
  "payment.reject": "Reject pending payments",
  "payment.reverse": "Reverse confirmed payments",
  "payment.evidence.view": "View payment slip images",
  "payment.duplicate_override": "Approve duplicate-warning overrides",
  "credit.apply": "Apply student credit to fees",
  "receipt.issue": "Issue and reprint receipts",
  "refund.request": "Request refunds",
  "refund.approve": "Approve refunds",
  "account.manage": "Manage cash/bank/wallet accounts",
  "transfer.create": "Record internal transfers",
  "income.create": "Record other income",
  "expense.create": "Create and submit expenses",
  "expense.approve": "Approve expenses",
  "expense.pay": "Mark expenses paid",
  "journal.read": "View journals and ledgers",
  "journal.manual": "Post manual journal entries",
  "reconcile.import": "Import bank statements",
  "reconcile.match": "Match bank statement lines",
  "cash_register.own": "Open/close own cash register",
  "cash_register.approve": "Review cash register closings",
  "period.close": "Close financial periods",
  "period.reopen.approve": "Approve re-opening closed periods",
  "report.finance": "View and export finance reports",
  "report.accounting": "View and export accounting statements",
  "budget.manage": "Manage budgets and forecasts",
  "audit.read": "View audit log",
  "settings.manage": "Manage system settings",
  "user.manage": "Manage users, roles and permissions",
  "backup.view": "View backup status",
  "task.assign": "Assign tasks to staff and see everyone's tasks",
} as const;

export type PermissionCode = keyof typeof PERMISSIONS;

const ALL = Object.keys(PERMISSIONS) as PermissionCode[];
const READ_REPORTS: PermissionCode[] = ["dashboard.home", "dashboard.finance", "report.finance", "report.accounting", "journal.read", "student.read"];

/** Default system roles (spec §33). Admin can create more roles in Settings. */
export const DEFAULT_ROLES: Record<string, { nameMy: string; nameEn: string; permissions: PermissionCode[] }> = {
  SCHOOL_OWNER: {
    nameMy: "ကျောင်းပိုင်ရှင်",
    nameEn: "School Owner",
    permissions: [...READ_REPORTS, "budget.manage", "audit.read", "fee.adjustment.approve", "refund.approve",
      "expense.approve", "period.reopen.approve", "payment.duplicate_override", "fee.schedule.approve", "payment.evidence.view",
      "import.approve", "task.assign"],
  },
  SUPER_ADMIN: {
    nameMy: "စနစ်စီမံသူ",
    nameEn: "Super Admin",
    // Technical admin. Deliberately has no finance-posting permissions (spec §33).
    // Owner (2026-12-07): Super Admin may VIEW monthly finance reports; still no posting.
    permissions: ["dashboard.home", "settings.manage", "user.manage", "backup.view", "audit.read", "academic_year.manage", "student.read", "student.write", "student.import", "report.finance", "dashboard.finance", "task.assign"],
  },
  PRINCIPAL: {
    nameMy: "ကျောင်းအုပ်",
    nameEn: "Principal",
    permissions: ["dashboard.home", "student.read", "report.finance", "task.assign"],
  },
  FINANCE_MANAGER: {
    nameMy: "ဘဏ္ဍာရေးမန်နေဂျာ",
    nameEn: "Finance Manager",
    permissions: ALL.filter((p) => !["settings.manage", "user.manage", "backup.view", "period.reopen.approve", "task.assign"].includes(p)),
  },
  ACCOUNTANT: {
    nameMy: "စာရင်းကိုင်",
    nameEn: "Accountant",
    permissions: [...READ_REPORTS, "journal.manual", "expense.create", "expense.pay", "reconcile.import", "reconcile.match",
      "income.create", "transfer.create", "fee.adjustment.request", "payment.evidence.view", "period.close"],
  },
  CASHIER: {
    nameMy: "ငွေကိုင်",
    nameEn: "Cashier",
    permissions: ["dashboard.home", "student.read", "payment.create", "payment.evidence.view", "receipt.issue", "cash_register.own", "fee.adjustment.request", "refund.request"],
  },
  AUDITOR: {
    nameMy: "စာရင်းစစ်",
    nameEn: "Auditor",
    permissions: [...READ_REPORTS, "audit.read", "payment.evidence.view"],
  },
};

export interface Actor {
  userId: string;
  permissions: ReadonlySet<string>;
  ip?: string;
  userAgent?: string;
}

export function can(actor: Actor, permission: PermissionCode): boolean {
  return actor.permissions.has(permission);
}

export function requirePermission(actor: Actor, permission: PermissionCode): void {
  if (!can(actor, permission)) throw new PermissionDenied(permission);
}
