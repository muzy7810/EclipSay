/** One foreground operation per owner. Cancellation invalidates late results,
 * including work (audio conversion) which cannot itself be aborted. */
export class PracticeOperationScope {
  private enabled = true;
  private active: { controller: AbortController; timer: ReturnType<typeof setTimeout> } | null = null;

  get pending() { return this.active !== null; }
  get available() { return this.enabled; }
  activate() { this.enabled = true; }
  close() { this.cancel(); this.enabled = false; }

  begin(timeoutMs = 90_000) {
    if (!this.enabled || this.active) return null;
    const controller = new AbortController();
    const operation = { controller, timer: setTimeout(() => controller.abort(), timeoutMs) };
    this.active = operation;
    return {
      signal: controller.signal,
      isCurrent: () => this.active === operation,
      finish: () => {
        clearTimeout(operation.timer);
        if (this.active === operation) this.active = null;
      },
    };
  }

  cancel() {
    if (!this.active) return;
    clearTimeout(this.active.timer);
    this.active.controller.abort();
    this.active = null;
  }
}
