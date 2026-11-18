"""把当前构建产物 + 服务端源码 + 迁移部署到装机版 Look。

顺序有讲究：
  1. 先杀进程 —— resources\\app.asar 之外的文件被 Windows 句柄锁住，没杀就 EBUSY
  2. postmaster.pid 常残留，无监听端口时删掉才能起
  3. server 是 `node --import tsx ./src/server.ts` 直跑 TS —— 拷源文件即生效
  4. @loomic/shared 在 server/node_modules 里是打包好的 dist —— 改 shared/src 必须重打再覆盖
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(r"D:\aaaaaaaaa\ALOOK")
APP = Path(r"C:\Users\34069\AppData\Local\Programs\Look")
RES = APP / "resources" / "look"
DATA = Path.home() / "AppData" / "Roaming" / "Look" / "data"

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def log(msg: str) -> None:
    print(msg, flush=True)


def kill_look() -> None:
    for name in ("Look", "postgres", "pg_ctl", "postgrest"):
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", f"Stop-Process -Name {name} -Force -ErrorAction SilentlyContinue"],
            capture_output=True,
        )
    time.sleep(12)


def alive(port: int, path: str = "/") -> bool:
    try:
        with opener.open(f"http://127.0.0.1:{port}{path}", timeout=4) as r:
            return r.status == 200
    except Exception:
        return False


def main() -> int:
    stamp = (ROOT / "apps/web/.next-standalone/BUILD_ID").read_text(encoding="utf-8").strip()
    log(f"部署 BUILD_ID = {stamp}")

    kill_look()

    # --- web -----------------------------------------------------------
    # 用 robocopy 而不是 shutil.copytree：在 Windows 上 copytree 曾漏掉
    # prerender-manifest.json / export-marker.json / images-manifest.json 这几个
    # 小 json（目标目录里就是没有），Next 启动立刻 ENOENT 退出。robocopy /MIR
    # 会做完整镜像并校验，rc<8 即成功。
    web_dst = RES / "web/.next-standalone"
    rc = subprocess.run(
        ["robocopy", str(ROOT / "apps/web/.next-standalone"), str(web_dst),
         "/MIR", "/XD", "cache", "/NFL", "/NDL", "/NJH", "/NJS", "/R:2", "/W:2"],
        capture_output=True,
    ).returncode
    if rc >= 8:
        log(f"robocopy 失败 rc={rc}")
        return 1
    for must in ("BUILD_ID", "prerender-manifest.json", "routes-manifest.json",
                 "required-server-files.json", "images-manifest.json"):
        if not (web_dst / must).exists():
            log(f"缺关键文件 {must} —— 中止，别启动半成品")
            return 1
    log(f"web 已镜像（BUILD_ID = {(web_dst / 'BUILD_ID').read_text(encoding='utf-8').strip()}）")

    # --- server 源码 ---------------------------------------------------
    for rel in ("http/skills.ts", "http/skills-marketplace.ts"):
        src = ROOT / "apps/server/src" / rel
        dst = RES / "server/src" / rel
        if src.exists() and dst.exists():
            shutil.copy2(src, dst)
            log(f"server/src/{rel} 已更新")

    # --- shared dist ---------------------------------------------------
    shared_src = ROOT / "packages/shared/dist"
    shared_dst = RES / "server/node_modules/@loomic/shared/dist"
    if shared_src.exists() and shared_dst.parent.exists():
        if shared_dst.exists():
            shutil.rmtree(shared_dst, ignore_errors=True)
        shutil.copytree(shared_src, shared_dst)
        log("shared/dist 已覆盖")

    # --- migrations ----------------------------------------------------
    mig_dst = RES / "migrations"
    copied = 0
    for sql in (ROOT / "supabase/migrations").glob("*.sql"):
        target = mig_dst / sql.name
        if not target.exists():
            shutil.copy2(sql, target)
            copied += 1
    log(f"新增迁移 {copied} 个")

    # --- 清 postmaster.pid 后启动 ---------------------------------------
    pid_file = DATA / "pg/postmaster.pid"
    if pid_file.exists():
        pid_file.unlink(missing_ok=True)
        log("已清 postmaster.pid")

    subprocess.Popen([str(APP / "Look.exe")])
    log("Look.exe 已启动，等待服务就绪…")

    deadline = time.time() + 300
    while time.time() < deadline:
        if alive(3003, "/api/health") and alive(3100, "/build-id"):
            log("3003 /api/health 200 · 3100 /build-id 200")
            return 0
        time.sleep(5)

    log("超时：服务未就绪")
    return 1


if __name__ == "__main__":
    sys.exit(main())