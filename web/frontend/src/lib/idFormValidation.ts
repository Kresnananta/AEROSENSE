export function installIndonesianValidation() {
  if (typeof document === "undefined") return;
  const isField = (el: EventTarget | null): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
    el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
  document.addEventListener("invalid", (e) => {
    const el = e.target;
    if (!isField(el)) return;
    const v = el.validity;
    let msg = "";
    if (v.valueMissing) msg = "Harap isi kolom ini.";
    else if (v.typeMismatch) msg = el instanceof HTMLInputElement && el.type === "email" ? "Masukkan alamat email yang valid." : el instanceof HTMLInputElement && el.type === "url" ? "Masukkan URL yang valid." : "Format isian belum sesuai.";
    else if (v.badInput) msg = "Masukkan nilai yang valid.";
    else if (v.rangeUnderflow && el instanceof HTMLInputElement) msg = `Nilai minimal adalah ${el.min}.`;
    else if (v.rangeOverflow && el instanceof HTMLInputElement) msg = `Nilai maksimal adalah ${el.max}.`;
    else if (v.tooShort && !(el instanceof HTMLSelectElement)) msg = `Minimal ${el.minLength} karakter.`;
    else if (v.tooLong && !(el instanceof HTMLSelectElement)) msg = `Maksimal ${el.maxLength} karakter.`;
    else if (v.stepMismatch) msg = "Sesuaikan langkah angka yang diperbolehkan.";
    else if (v.patternMismatch) msg = "Format isian tidak sesuai pola yang diminta.";
    if (msg) el.setCustomValidity(msg);
  }, true);
  const clear = (e: Event) => {
    if (isField(e.target) && e.target.validity.customError) e.target.setCustomValidity("");
  };
  document.addEventListener("input", clear, true);
  document.addEventListener("change", clear, true);
}
