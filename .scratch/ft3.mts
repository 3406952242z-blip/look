import { loadFontFile } from "../apps/server/src/features/fonts/font-file.js";
for (const f of ["Virgil", "Helvetica", "Segoe UI Emoji", "Noto Sans SC", "Cascadia Code", "NoSuchFont"]) {
  const r = await loadFontFile(f, 400);
  console.log(f, "→", r ? `${r.data.length} bytes via ${r.resolvedFrom ?? "google"}` : "FAILED");
}
