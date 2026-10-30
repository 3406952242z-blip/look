"""
Codemod: 把给人看的中文包进 t()，并给组件补 useLocale 钩子。

只动两类高置信度的位置：
  1. JSX 文本节点：>中文文字< → >{t("中文文字")}<
  2. 常见可见属性：placeholder / title / aria-label / alt / label / description → {t("...")}
跳过：模板字符串（含 ${}）、console、抛错消息、类名、路径。
跑完用 tsc 兜底，缺钩子的地方会直接编译不过，逐个补。
"""
import re
import sys
import pathlib

ROOT = pathlib.Path(r"D:\aaaaaaaaa\ALOOK\apps\web\src")
CJK = re.compile(r"[\u4e00-\u9fa5]")
ATTRS = ("placeholder", "title", "aria-label", "alt", "label", "description", "emptyText")

files = [pathlib.Path(p) for p in sys.argv[1:]] or list(ROOT.rglob("*.tsx"))


def wrap_jsx_text(src: str) -> tuple[str, int]:
    """>中文< → >{t("中文")}<，逐行处理并要求同一行里 '>' 之前出现过 '<'。

    这个约束是为了避开 TypeScript 的类型语法：`| null>` 这类泛型/联合类型后面跟 `;`
    或 `（` 时，形状和 JSX 文本节点一模一样，放宽就会把类型声明一起包进 t()。
    """
    count = 0
    out_lines = []

    def replace_in_line(line: str) -> str:
        nonlocal count

        def repl(m: re.Match) -> str:
            nonlocal count
            text = m.group(1)
            core = text.strip()
            if not core or not CJK.search(core):
                return m.group(0)
            if any(ch in core for ch in "{}$`<>&"):
                return m.group(0)
            lead = text[: len(text) - len(text.lstrip())]
            trail = text[len(text.rstrip()) :]
            count += 1
            escaped = core.replace('"', '\\"')
            return f">{lead}{{t(\"{escaped}\")}}{trail}<"

        result = []
        last = 0
        for m in re.finditer(r">([^<>{}]*[\u4e00-\u9fa5][^<>{}]*)<", line):
            # 同一个 '>' 前面必须出现过 '<'（说明是标签闭合，不是类型语法）
            if "<" not in line[: m.start()]:
                continue
            result.append(line[last : m.start()])
            result.append(repl(m))
            last = m.end()
        result.append(line[last:])
        return "".join(result)

    for line in src.split("\n"):
        out_lines.append(replace_in_line(line))
    return "\n".join(out_lines), count


def wrap_attrs(src: str) -> tuple[str, int]:
    count = 0
    for attr in ATTRS:
        pattern = re.compile(rf'\b{attr}="([^"{{}}]*[\u4e00-\u9fa5][^"{{}}]*)"')

        def repl(m: re.Match) -> str:
            nonlocal count
            count += 1
            return f'{attr}={{t("{m.group(1).replace(chr(34), chr(92) + chr(34))}")}}'

        src = pattern.sub(repl, src)
    return src, count


def ensure_hook(src: str) -> tuple[str, bool]:
    """给用了 t() 但没声明钩子的函数补一行。"""
    if "t(\"" not in src:
        return src, False
    changed = False

    if 'from "@/lib/i18n"' not in src:
        # 在最后一个 import 之后插入
        imports = list(re.finditer(r"^import .*?;$", src, re.M))
        if imports:
            last = imports[-1]
            src = src[: last.end()] + '\nimport { useLocale } from "@/lib/i18n";' + src[last.end() :]
        else:
            src = 'import { useLocale } from "@/lib/i18n";\n' + src
        changed = True

    # 找所有函数体（function 声明与 const 箭头函数）
    pattern = re.compile(r"(?:export\s+)?(?:default\s+)?function\s+(\w+)\s*\([^)]*\)[^{]*\{|const\s+(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{")
    spans = []
    for m in pattern.finditer(src):
        start = m.end()
        depth = 1
        i = start
        while i < len(src) and depth:
            if src[i] == "{":
                depth += 1
            elif src[i] == "}":
                depth -= 1
            i += 1
        body = src[start : i - 1]
        if 't("' not in body:
            continue
        if re.search(r"\bconst\s*\{[^}]*\bt\b[^}]*\}\s*=\s*useLocale\(\)", body):
            continue
        # 跳过不是组件的函数（名字小写且不含大写字母）
        name = m.group(1) or m.group(2) or ""
        if not name or not re.search(r"[A-Z]", name):
            continue
        spans.append((start, i - 1, m.end()))

    # 只保留最外层：嵌套函数里不重复注入（事件处理函数也不是组件）
    outer = [s_ for s_ in spans if not any(o is not s_ and o[0] <= s_[0] and s_[1] <= o[1] for o in spans)]
    inserts = []
    for start, _end, head_end in outer:
        line_end = src.find("\n", head_end)
        if line_end == -1:
            continue
        indent = re.match(r"[ \t]*", src[src.rfind("\n", 0, head_end) + 1 :]).group(0) + "  "
        inserts.append((line_end + 1, f"{indent}const {{ t }} = useLocale();\n"))
        changed = True

    for pos, text in sorted(inserts, reverse=True):
        src = src[:pos] + text + src[pos:]
    return src, changed


total_text = total_attr = touched = 0
for path in files:
    src = path.read_text(encoding="utf-8")
    if not CJK.search(src):
        continue
    new, c1 = wrap_jsx_text(src)
    new, c2 = wrap_attrs(new)
    if c1 + c2 == 0:
        continue
    new, _ = ensure_hook(new)
    if new != src:
        path.write_text(new, encoding="utf-8")
        touched += 1
        total_text += c1
        total_attr += c2
        print(f"{c1:3} 文本 + {c2:2} 属性  {path}")

print(f"\n改了 {touched} 个文件：文本 {total_text} 处，属性 {total_attr} 处")