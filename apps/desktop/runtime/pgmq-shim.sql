-- pgmq 兼容层（纯 PL/pgSQL，无需 C 扩展）
-- 用途：桌面安装包在本地 Postgres 上提供 worker 队列。
-- 只实现 apps/server/src/queue/pgmq-client.ts 实际调用的 6 个函数，
-- 签名与官方 pgmq 一致，因此后端代码一行都不用改。
--
-- 内部实现刻意简化：官方是「每个队列一张表」，这里用一张带 queue_name 列的表。
-- 因为所有访问都走函数，外部不可见，单用户桌面场景也不需要分表带来的隔离。

CREATE SCHEMA IF NOT EXISTS pgmq;

CREATE TABLE IF NOT EXISTS pgmq.messages (
  msg_id      bigserial   PRIMARY KEY,
  queue_name  text        NOT NULL,
  read_ct     integer     NOT NULL DEFAULT 0,
  enqueued_at timestamptz NOT NULL DEFAULT now(),
  vt          timestamptz NOT NULL DEFAULT now(),
  message     jsonb       NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pgmq_queue_vt  ON pgmq.messages (queue_name, vt, msg_id);
CREATE INDEX IF NOT EXISTS idx_pgmq_queue_msg ON pgmq.messages (queue_name, msg_id);

CREATE TABLE IF NOT EXISTS pgmq.archived (
  msg_id      bigint      NOT NULL,
  queue_name  text        NOT NULL,
  read_ct     integer     NOT NULL DEFAULT 0,
  enqueued_at timestamptz NOT NULL,
  vt          timestamptz NOT NULL,
  message     jsonb       NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (queue_name, msg_id)
);

-- ---------------------------------------------------------------- send
-- 项目读 rows[0].send，所以返回列名必须叫 send（= 函数名）
CREATE OR REPLACE FUNCTION pgmq.send(p_queue text, p_msg jsonb, p_delay integer DEFAULT 0)
RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  new_id integer;
BEGIN
  INSERT INTO pgmq.messages (queue_name, message, vt)
  VALUES (p_queue, p_msg, now() + make_interval(secs => greatest(p_delay, 0)))
  RETURNING msg_id::integer INTO new_id;
  RETURN new_id;
END;
$$;

-- ---------------------------------------------------------------- read
CREATE OR REPLACE FUNCTION pgmq.read(p_queue text, p_vt integer, p_qty integer DEFAULT 1)
RETURNS TABLE (msg_id bigint, read_ct integer, enqueued_at timestamptz, vt timestamptz, message jsonb)
LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT m.msg_id AS mid
      FROM pgmq.messages m
     WHERE m.queue_name = p_queue
       AND m.vt <= now()
     ORDER BY m.msg_id
     LIMIT greatest(p_qty, 0)
     FOR UPDATE SKIP LOCKED
  )
  UPDATE pgmq.messages t
     SET read_ct = t.read_ct + 1,
         vt      = now() + make_interval(secs => greatest(p_vt, 0))
   WHERE t.msg_id IN (SELECT mid FROM picked)
  RETURNING t.msg_id, t.read_ct, t.enqueued_at, t.vt, t.message;
END;
$$;

-- ---------------------------------------------------------------- read_with_poll
-- 服务端长轮询：等到有消息或超时，避免 worker 空转打 DB
CREATE OR REPLACE FUNCTION pgmq.read_with_poll(
  p_queue text, p_vt integer, p_qty integer,
  p_max_poll_seconds integer DEFAULT 5, p_poll_interval_ms integer DEFAULT 500
)
RETURNS TABLE (msg_id bigint, read_ct integer, enqueued_at timestamptz, vt timestamptz, message jsonb)
LANGUAGE plpgsql AS $$
DECLARE
  -- 必须用 clock_timestamp()：now() 在整个事务内是固定值，
  -- 用它判断超时会永远不满足，函数直接死循环。
  deadline timestamptz := clock_timestamp() + make_interval(secs => greatest(p_max_poll_seconds, 0));
BEGIN
  LOOP
    RETURN QUERY SELECT * FROM pgmq.read(p_queue, p_vt, p_qty);
    EXIT WHEN FOUND;
    EXIT WHEN clock_timestamp() >= deadline;
    PERFORM pg_sleep(greatest(p_poll_interval_ms, 50) / 1000.0);
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------- delete
CREATE OR REPLACE FUNCTION pgmq.delete(p_queue text, p_msg_id bigint)
RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  n integer;
BEGIN
  DELETE FROM pgmq.messages
   WHERE queue_name = p_queue AND msg_id = p_msg_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END;
$$;

-- ---------------------------------------------------------------- archive
CREATE OR REPLACE FUNCTION pgmq.archive(p_queue text, p_msg_id bigint)
RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  moved integer;
BEGIN
  WITH d AS (
    DELETE FROM pgmq.messages
     WHERE queue_name = p_queue AND msg_id = p_msg_id
    RETURNING msg_id, queue_name, read_ct, enqueued_at, vt, message
  ), i AS (
    INSERT INTO pgmq.archived (msg_id, queue_name, read_ct, enqueued_at, vt, message)
    SELECT msg_id, queue_name, read_ct, enqueued_at, vt, message FROM d
    ON CONFLICT (queue_name, msg_id) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO moved FROM d;
  RETURN moved > 0;
END;
$$;

-- ---------------------------------------------------------------- set_vt
-- 把消息的可见时间往后推（续租），用于长任务心跳
CREATE OR REPLACE FUNCTION pgmq.set_vt(p_queue text, p_msg_id bigint, p_vt integer)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE pgmq.messages
     SET vt = now() + make_interval(secs => greatest(p_vt, 0))
   WHERE queue_name = p_queue AND msg_id = p_msg_id;
END;
$$;

-- ---------------------------------------------------------------- 便捷：建队列
-- 官方 pgmq.create() 会建表；这里队列是逻辑概念，只需确认 schema 存在
CREATE OR REPLACE FUNCTION pgmq.create(p_queue text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1;  -- 单表实现下无需做任何事
END;
$$;