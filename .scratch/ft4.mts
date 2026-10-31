import { loadFontFile } from "../apps/server/src/features/fonts/font-file.js";
for (const f of ["MicrosoftYaHei", "Microsoft YaHei", "Helvetica", "CascadiaCode-Regular", "Virgil", "Excalifont"]) {
  const r = await loadFontFile(f, 400);
  console.log(f.padEnd(22), r ? `${r.data.length} bytes via ${r.resolvedFrom ?? "google"}` : "FAILED");
}
