export function withTimeoutSignal(timeoutMs: number, parent?: AbortSignal): AbortSignal {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.any === "function" &&
    typeof AbortSignal.timeout === "function"
  ) {
    const timeout = AbortSignal.timeout(timeoutMs);
    return parent ? AbortSignal.any([parent, timeout]) : timeout;
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
    const err = new Error("Request timed out");
    err.name = "TimeoutError";
    controller.abort(err);
  }, timeoutMs);
  if (parent) {
    if (parent.aborted) {
      globalThis.clearTimeout(timer);
      controller.abort(parent.reason);
      return controller.signal;
    }
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      controller.abort(parent.reason);
    };
    parent.addEventListener("abort", onAbort, { once: true });
    controller.signal.addEventListener(
      "abort",
      () => {
        globalThis.clearTimeout(timer);
        parent.removeEventListener("abort", onAbort);
      },
      { once: true },
    );
  }
  return controller.signal;
}
