/**
 * MIZ OpenCode Desktop presentation-state adapter.
 * Stores menu metadata, approval displays and policy warnings only. It does not
 * register real OpenCode UI actions or authorize/execute operations; ApprovalManager
 * and broker authorization remain the sole decision/execution authorities.
 */

export interface DesktopMenuItem {
  readonly id: string;
  readonly label: string;
  readonly command: string;
  readonly shortcut?: string;
  readonly icon?: string;
}

export interface ApprovalDisplay {
  readonly approvalId: string;
  readonly operation: string;
  readonly target: string;
  readonly riskSummary: string;
  readonly status: "pending" | "approved" | "denied";
}

export interface PolicyViolationWarning {
  readonly operation: string;
  readonly target: string;
  readonly reason: string;
  readonly severity: "info" | "warning" | "error";
  readonly timestamp: string;
}

export class OpenCodeDesktopIntegration {
  private menuItems: DesktopMenuItem[] = [];
  private approvalDisplays: Map<string, ApprovalDisplay> = new Map();
  private warnings: PolicyViolationWarning[] = [];
  private maxWarnings = 100;

  registerMenuItem(item: DesktopMenuItem): void {
    if (!item.id?.trim() || !item.label?.trim() || !item.command?.trim()) throw new Error("Menu item id, label and command are required");
    if (this.menuItems.some((m) => m.id === item.id)) {
      throw new Error(`Menu item already registered: ${item.id}`);
    }
    this.menuItems.push({ ...item });
  }

  getMenuItems(): DesktopMenuItem[] {
    return this.menuItems.map((item) => ({ ...item }));
  }

  unregisterMenuItem(id: string): boolean {
    const idx = this.menuItems.findIndex((m) => m.id === id);
    if (idx === -1) return false;
    this.menuItems.splice(idx, 1);
    return true;
  }

  /** Show an approval workflow display. */
  showApproval(display: ApprovalDisplay): void {
    if (!display.approvalId?.trim() || !display.operation?.trim() || !display.target?.trim() || !display.riskSummary?.trim()) throw new Error("Approval display fields are required");
    this.approvalDisplays.set(display.approvalId, { ...display });
  }

  getApprovalDisplay(approvalId: string): ApprovalDisplay | undefined {
    const display = this.approvalDisplays.get(approvalId);
    return display ? { ...display } : undefined;
  }

  listPendingApprovals(): ApprovalDisplay[] {
    return Array.from(this.approvalDisplays.values()).filter((a) => a.status === "pending").map((a) => ({ ...a }));
  }

  /**
   * Presentation-only compatibility method. UI state cannot approve or deny an
   * operation; authoritative decisions must be recorded by ApprovalManager.
   */
  updateApprovalStatus(_approvalId: string, _status: "approved" | "denied"): boolean {
    return false;
  }

  /** Reflect a status already issued by the authoritative broker/ApprovalManager. */
  reflectBrokerApprovalStatus(approvalId: string, status: "approved" | "denied"): boolean {
    const display = this.approvalDisplays.get(approvalId);
    if (!display || display.status !== "pending") return false;
    this.approvalDisplays.set(approvalId, { ...display, status });
    return true;
  }

  /** Emit a policy violation warning. */
  warnViolation(warning: Omit<PolicyViolationWarning, "timestamp">): void {
    if (!warning.operation?.trim() || !warning.target?.trim() || !warning.reason?.trim() || !["info", "warning", "error"].includes(warning.severity)) throw new Error("Invalid policy violation warning");
    const full: PolicyViolationWarning = { ...warning, timestamp: new Date().toISOString() };
    this.warnings.push(full);
    if (this.warnings.length > this.maxWarnings) {
      this.warnings.splice(0, this.warnings.length - this.maxWarnings);
    }
  }

  getWarnings(limit?: number): PolicyViolationWarning[] {
    if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1)) throw new Error("Warning limit must be a positive integer");
    if (limit !== undefined) return this.warnings.slice(-limit).map((warning) => ({ ...warning }));
    return this.warnings.map((warning) => ({ ...warning }));
  }

  clearWarnings(): void {
    this.warnings = [];
  }
}

export default OpenCodeDesktopIntegration;
