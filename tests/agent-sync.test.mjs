import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { claim, readOwner, release, takeover } from "../scripts/agent-sync.mjs";

function fixture() {
  const base = path.resolve(os.tmpdir());
  const dir = mkdtempSync(path.join(base, "look-agent-sync-test-"));
  return {
    dir,
    cleanup() {
      const resolved = path.resolve(dir);
      if (
        path.dirname(resolved) !== base ||
        !path.basename(resolved).startsWith("look-agent-sync-test-")
      ) {
        throw new Error("Refusing to clean an unexpected test path");
      }
      for (const name of readdirSync(resolved)) {
        if (
          name !== "owner.json" &&
          !/^owner\.previous-[\w-]+\.json$/.test(name)
        ) {
          throw new Error("Unexpected test file");
        }
        unlinkSync(path.join(resolved, name));
      }
      rmdirSync(resolved);
    },
  };
}

test("claim is exclusive even for another session of the same agent", () => {
  const f = fixture();
  try {
    claim(f.dir, "codex");
    assert.equal(readOwner(f.dir).agent, "codex");
    assert.throws(() => claim(f.dir, "codex"), /已有协作标记/);
    assert.throws(() => claim(f.dir, "hermes"), /已有协作标记/);
  } finally {
    f.cleanup();
  }
});

test("only the matching agent can release a claim", () => {
  const f = fixture();
  try {
    claim(f.dir, "codex");
    assert.throws(() => release(f.dir, "hermes"), /只能释放/);
    assert.equal(readOwner(f.dir).agent, "codex");
    release(f.dir, "codex");
    assert.equal(readOwner(f.dir), null);
  } finally {
    f.cleanup();
  }
});

test("takeover requires confirmation and preserves the previous marker", () => {
  const f = fixture();
  try {
    claim(f.dir, "codex");
    assert.throws(() => takeover(f.dir, "hermes", false), /确认前一 Agent/);
    assert.equal(readOwner(f.dir).agent, "codex");
    takeover(f.dir, "hermes", true);
    assert.equal(readOwner(f.dir).agent, "hermes");
    const history = readdirSync(f.dir).filter((name) =>
      name.startsWith("owner.previous-"),
    );
    assert.equal(history.length, 1);
    assert.equal(
      JSON.parse(readFileSync(path.join(f.dir, history[0]), "utf8")).agent,
      "codex",
    );
  } finally {
    f.cleanup();
  }
});

test("damaged markers fail closed and can be preserved during an explicit takeover", () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.dir, "owner.json"), "{bad");
    assert.throws(() => readOwner(f.dir), /无法读取/);
    assert.throws(() => claim(f.dir, "hermes"), /无法读取/);
    takeover(f.dir, "hermes", true);
    assert.equal(readOwner(f.dir).agent, "hermes");
    const history = readdirSync(f.dir).filter((name) =>
      name.startsWith("owner.previous-"),
    );
    assert.equal(history.length, 1);
    assert.equal(readFileSync(path.join(f.dir, history[0]), "utf8"), "{bad");
  } finally {
    f.cleanup();
  }
});

test("unknown agents cannot create or release markers", () => {
  const f = fixture();
  try {
    assert.throws(() => claim(f.dir, "other"), /Agent 必须/);
    assert.throws(() => release(f.dir, "other"), /Agent 必须/);
    assert.equal(readOwner(f.dir), null);
  } finally {
    f.cleanup();
  }
});
