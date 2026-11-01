import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useWebSocket } from "../src/hooks/use-websocket";

/**
 * 这一组锁的是「长工具调用期间前端不该自己判死」的底层机制：
 * 服务端在 run 进行中每 15 秒发一帧 keep-alive，但帧里没有 runId、也不是 StreamEvent。
 * 之前 onmessage 只认 type === "event"，心跳被当成未知类型静默丢弃，
 * 于是出图（40s+）时前端 90 秒收不到任何东西，把还在跑的一轮写成「连接中断」。
 */
class FakeWebSocket {
  static OPEN = 1;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }

  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

describe("useWebSocket activity signal", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mount = async () => {
    const hook = renderHook(() => useWebSocket(() => "test-token"));
    await waitFor(() =>
      expect(FakeWebSocket.instances.length).toBeGreaterThan(0),
    );
    // React 可能挂载两次（StrictMode 语义），旧 socket 的回调不会派发到当前监听器集合，
    // 所以统一往所有实例上打帧，只关心"当前活着的那条连接收到帧会怎样"。
    const emit = (payload: unknown) => {
      for (const inst of FakeWebSocket.instances) inst.emit(payload);
    };
    const emitRaw = (data: string) => {
      for (const inst of FakeWebSocket.instances) inst.onmessage?.({ data });
    };
    return { ...hook, emit, emitRaw };
  };

  it("把 keep-alive 帧当作活动信号（心跳没有 runId，也不是 StreamEvent）", async () => {
    const { result, emit, emitRaw } = await mount();
    const onActivity = vi.fn();
    const onEvent = vi.fn();

    result.current.onActivity(onActivity);
    result.current.onEvent(onEvent);

    emit({ type: "keep-alive" });

    expect(onActivity).toHaveBeenCalledTimes(1);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it("正常的 stream event 既算活动、也照旧派发给 onEvent", async () => {
    const { result, emit, emitRaw } = await mount();
    const onActivity = vi.fn();
    const onEvent = vi.fn();

    result.current.onActivity(onActivity);
    result.current.onEvent(onEvent);

    emit({
      type: "event",
      event: { type: "message.delta", delta: "hi", runId: "r1" },
    });

    expect(onActivity).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("解析不了的帧不算活动，避免把垃圾数据当成服务端还活着", async () => {
    const { result, emit, emitRaw } = await mount();
    const onActivity = vi.fn();

    result.current.onActivity(onActivity);
    emitRaw("not json{");

    expect(onActivity).not.toHaveBeenCalled();
  });

  it("取消订阅后不再回调", async () => {
    const { result, emit, emitRaw } = await mount();
    const onActivity = vi.fn();

    const stop = result.current.onActivity(onActivity);
    stop();
    emit({ type: "keep-alive" });

    expect(onActivity).not.toHaveBeenCalled();
  });
});
