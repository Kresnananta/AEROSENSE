export function safeExternalUrl(raw: string | null | undefined): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return parsed.href;
  } catch {
    return undefined;
  }
  return undefined;
}

export function safeDownloadBlob(blob: Blob, filename: string) {
  const safeName = filename
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 120) || "download";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
