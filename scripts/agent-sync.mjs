import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  constants,
  copyFileSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const ownerDir = path.join(repoRoot, "tmp", "agent-sync");
const agents = new Set(["codex", "hermes"]);

function requireAgent(agent) {
  if (!agents.has(agent)) throw new Error("Agent 必须是 codex 或 hermes。");
}

function ownerPath(dir) {
  return path.join(dir, "owner.json");
}

export function readOwner(dir) {
  let data;
  try {
    data = readFileSync(ownerPath(dir), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const owner = JSON.parse(data);
    if (
      !agents.has(owner.agent) ||
      typeof owner.claimedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(owner.claimedAt)
    )
      throw new Error();
    return { agent: owner.agent, claimedAt: owner.claimedAt };
  } catch {
    throw new Error("协作标记无法读取；确认前一 Agent 停止后才能接手。");
  }
}

export function claim(dir, agent) {
  requireAgent(agent);
  mkdirSync(dir, { recursive: true });
  const owner = { agent, claimedAt: new Date().toISOString() };
  try {
    writeFileSync(ownerPath(dir), `${JSON.stringify(owner)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
  } catch (error) {
    if (error.code === "EEXIST") {
      const existing = readOwner(dir);
      throw new Error(
        `已有协作标记：${existing?.agent ?? "状态已变更"}；请先确认写入者。`,
      );
    }
    throw error;
  }
  return owner;
}

export function release(dir, agent) {
  requireAgent(agent);
  const existing = readOwner(dir);
  if (!existing) throw new Error("当前没有协作标记。");
  if (existing.agent !== agent)
    throw new Error("只能释放当前 Agent 自己的标记。");
  unlinkSync(ownerPath(dir));
  return existing;
}

export function takeover(dir, agent, previousStopped) {
  requireAgent(agent);
  if (previousStopped !== true)
    throw new Error("必须先确认前一 Agent 已停止。");
  mkdirSync(dir, { recursive: true });
  try {
    const history = `owner.previous-${Date.now()}-${randomUUID()}.json`;
    copyFileSync(
      ownerPath(dir),
      path.join(dir, history),
      constants.COPYFILE_EXCL,
    );
    unlinkSync(ownerPath(dir));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return claim(dir, agent);
}

function git(args) {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function status() {
  const raw = git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const records = raw.split("\0");
  const changes = [];
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (!record) continue;
    const change = { status: record.slice(0, 2), path: record.slice(3) };
    if (/[RC]/.test(change.status)) change.previousPath = records[++i];
    changes.push(change);
  }
  return {
    directory: repoRoot,
    branch: git(["branch", "--show-current"]).trim(),
    head: git(["rev-parse", "HEAD"]).trim(),
    owner: readOwner(ownerDir),
    changes,
    taskCard: "docs/agent-handoff/LIVE_HANDOFF.md",
  };
}

function main(args) {
  const [command = "status", agent, option, ...extra] = args;
  let result;
  if (command === "status" && !agent) result = status();
  else if (command === "claim" && !option) result = claim(ownerDir, agent);
  else if (command === "release" && !option) result = release(ownerDir, agent);
  else if (
    command === "takeover" &&
    option === "--previous-stopped" &&
    extra.length === 0
  ) {
    result = takeover(ownerDir, agent, true);
  } else {
    throw new Error(
      "用法：status | claim codex|hermes | release codex|hermes | takeover codex|hermes --previous-stopped",
    );
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`协作状态操作未完成：${error.message}\n`);
    process.exitCode = 1;
  }
}
