/** Sanity check for the canvas review rules — fixtures in, issues out. */
import { reviewCanvas, summarizeReview } from "../apps/web/src/lib/canvas-review.ts";

const elements = [
  // 10px grey text on white: too small AND too low contrast
  { id: "t1", type: "text", x: 100, y: 100, width: 60, height: 12, text: "小字", fontSize: 10, strokeColor: "#EEEEEE" },
  // readable headline
  { id: "t2", type: "text", x: 100, y: 200, width: 300, height: 48, text: "标题", fontSize: 48, strokeColor: "#111111" },
  // text covered by an opaque rectangle drawn over it
  { id: "t3", type: "text", x: 100, y: 300, width: 120, height: 24, text: "被盖住", fontSize: 24, strokeColor: "#111111" },
  { id: "r1", type: "rectangle", x: 90, y: 290, width: 200, height: 60, backgroundColor: "#333333", opacity: 100 },
  // leftover empty text box
  { id: "t4", type: "text", x: 400, y: 400, width: 40, height: 20, text: "   ", fontSize: 20, strokeColor: "#111111" },
  // extra type sizes to trip the scale check
  { id: "t5", type: "text", x: 400, y: 500, width: 40, height: 20, text: "a", fontSize: 14, strokeColor: "#111111" },
  { id: "t6", type: "text", x: 400, y: 560, width: 40, height: 20, text: "b", fontSize: 18, strokeColor: "#111111" },
  { id: "t7", type: "text", x: 400, y: 620, width: 40, height: 20, text: "c", fontSize: 28, strokeColor: "#111111" },
];

const issues = reviewCanvas(elements, "#FFFFFF");
console.log("summary:", summarizeReview(issues));
for (const issue of issues) {
  console.log(`[${issue.severity}] ${issue.title} — ${issue.detail} (${issue.elementIds.join(",") || "n/a"})`);
}
const ids = new Set(issues.map((issue) => issue.id.split("-")[0]));
for (const expected of ["small", "contrast", "covered", "empty", "type"]) {
  const hit = issues.some((issue) => issue.id.startsWith(expected));
  console.log(`${hit ? "PASS" : "MISS"} ${expected}`);
}
// 带真实画板（1080x1080 背景）时，出血检查才应触发
const withBoard = [
  { id: "board", type: "rectangle", x: 0, y: 0, width: 1080, height: 1080, backgroundColor: "#FFFFFF", opacity: 100 },
  { id: "edge", type: "text", x: 4, y: 500, width: 200, height: 40, text: "贴边", fontSize: 32, strokeColor: "#111111" },
  { id: "safe", type: "text", x: 200, y: 500, width: 200, height: 40, text: "安全", fontSize: 32, strokeColor: "#111111" },
];
const boardIssues = reviewCanvas(withBoard, "#FFFFFF");
const bleed = boardIssues.find((issue) => issue.id === "bleed");
console.log("bleed:", bleed ? `${bleed.title} → ${bleed.elementIds.join(",")}` : "none");
