#!/usr/bin/env bash
# Look web 部署：先停、再建、后起、最后验。
#
# 为什么顺序不能反：`next build` 是原地重写 .next。旧进程还活着的时候构建，
# 它读到的就是半套 manifest，任何路由都可能返回 404 —— 表现是「服务没挂，
# 但页面 404」，比直接 502 更难判断（我们踩过一次，用户截图看到 /login 404）。
#
# 用法：
#   bash scripts/deploy-web.sh           # 完整部署
#   bash scripts/deploy-web.sh --verify  # 只校验当前线上状态
set -uo pipefail

ROOT="D:/aaaaaaaaa/ALOOK"
WEB="$ROOT/apps/web"
LOG="D:/aaaaaaaaa/hermes/cache/scratch/look-logs"
PORT=3000
URL_LOCAL="http://127.0.0.1:$PORT"
URL_GW="http://127.0.0.1:8080"

kill_port() {
  powershell -NoProfile -Command \
    "Get-NetTCPConnection -LocalPort $1 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id \$_.OwningProcess -Force }" \
    >/dev/null 2>&1
}

start_web() {
  powershell -NoProfile -Command \
    "Start-Process -FilePath 'npx.cmd' -ArgumentList 'next','start','-p','$PORT','-H','0.0.0.0' -WorkingDirectory '$WEB' -RedirectStandardOutput '$LOG/web-prod.log' -RedirectStandardError '$LOG/web-prod.err.log' -WindowStyle Hidden -PassThru | Select-Object -ExpandProperty Id"
}

verify() {
  local ok=1
  local want got code
  want="$(cat "$WEB/.next/BUILD_ID" 2>/dev/null)"
  got="$(curl -s -m 5 "$URL_LOCAL/build-id" | sed -E 's/.*"buildId":"([^"]+)".*/\1/')"
  echo "构建号  产物=$want  线上=$got"
  [ "$want" = "$got" ] || { echo "✗ build-id 不一致"; ok=0; }

  for path in /login /home /; do
    code="$(curl -s -m 8 -o /dev/null -w '%{http_code}' "$URL_LOCAL$path")"
    echo "本地 $path -> $code"
    [ "$code" = "200" ] || { echo "✗ $path 不是 200"; ok=0; }
  done

  code="$(curl -s -m 8 -o /dev/null -w '%{http_code}' "$URL_GW/login")"
  echo "网关  /login -> $code"
  [ "$code" = "200" ] || { echo "✗ 网关 /login 不是 200"; ok=0; }

  code="$(curl -s -m 8 -o /dev/null -w '%{http_code}' "$URL_GW/api/health")"
  echo "网关  /api/health -> $code（期望 200）"
  [ "$code" = "200" ] || { echo "✗ 网关没把 /api 转到 3002"; ok=0; }

  [ "$ok" = "1" ] && echo "✓ 全部通过" || echo "✗ 有失败项，别交付"
  return $((1 - ok))
}

if [ "${1:-}" = "--verify" ]; then
  verify
  exit $?
fi

echo "[1/4] 停 web（必须先停，别让旧进程读半套 .next）"
kill_port $PORT
sleep 2

echo "[2/4] 构建"
cd "$WEB" || exit 1
if ! npx next build > "$LOG/web-build.log" 2>&1; then
  echo "✗ 构建失败，看 $LOG/web-build.log —— 线上仍是上一次的产物，别慌"
  exit 1
fi

echo "[3/4] 起 web"
start_web >/dev/null
sleep 14

echo "[4/4] 校验"
verify