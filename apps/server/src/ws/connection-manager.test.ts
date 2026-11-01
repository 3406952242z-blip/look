import { describe, expect, it } from "vitest";

import { ConnectionManager } from "./connection-manager.js";

/**
 * 心跳必须送到「正在看这块画布的所有连接」，而不是只送给发起 run 的那一条。
 * 手机切后台再回来、桌面端刷新标签页之后 connectionId 都换了，
 * 旧连接上发心跳 = 新连接一声不响 = 前端看门狗把还在跑的出图判成「连接中断」。
 */
function fakeSocket() {
  const frames: string[] = [];
  return {
    readyState: 1,
    frames,
    send(payload: string) {
      frames.push(payload);
    },
  };
}

describe("ConnectionManager.keepAliveToCanvas", () => {
  it("给同一块画布上的每一条连接各发一帧 keep-alive", () => {
    const manager = new ConnectionManager();
    const a = fakeSocket();
    const b = fakeSocket();
    manager.register("c1", "u1", a as never);
    manager.register("c2", "u1", b as never);
    manager.bindCanvas("c1", "canvas-1");
    manager.bindCanvas("c2", "canvas-1"); // 刷新后的新连接，同样在看这块画布

    manager.keepAliveToCanvas("canvas-1");

    expect(a.frames.map((f) => JSON.parse(f))).toEqual([
      { type: "keep-alive" },
    ]);
    expect(b.frames.map((f) => JSON.parse(f))).toEqual([
      { type: "keep-alive" },
    ]);
  });

  it("不打扰看别的画布的连接", () => {
    const manager = new ConnectionManager();
    const mine = fakeSocket();
    const other = fakeSocket();
    manager.register("c1", "u1", mine as never);
    manager.register("c2", "u2", other as never);
    manager.bindCanvas("c1", "canvas-1");
    manager.bindCanvas("c2", "canvas-2");

    manager.keepAliveToCanvas("canvas-1");

    expect(mine.frames).toHaveLength(1);
    expect(other.frames).toHaveLength(0);
  });

  it("跳过已经断掉的连接，不抛异常", () => {
    const manager = new ConnectionManager();
    const gone = fakeSocket();
    gone.readyState = 3;
    manager.register("c1", "u1", gone as never);
    manager.bindCanvas("c1", "canvas-1");

    expect(() => manager.keepAliveToCanvas("canvas-1")).not.toThrow();
    expect(gone.frames).toHaveLength(0);
  });

  it("没人观看的画布不报错", () => {
    const manager = new ConnectionManager();
    expect(() => manager.keepAliveToCanvas("nobody-here")).not.toThrow();
  });
});
