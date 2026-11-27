-- 幂等键索引：payload->>'client_operation_id'
--
-- 生成接口现在会在建作业前用这个键查一次「同一次用户操作是否已经建过作业」。
-- 没有索引时那是一次全表 JSONB 扫描；作业表越攒越大，重发的接口会越来越慢。
-- 用局部索引（只索引带这个键的行）把体积压到最小。

create index if not exists background_jobs_client_operation_id_idx
  on public.background_jobs ((payload ->> 'client_operation_id'))
  where payload ? 'client_operation_id';

comment on index public.background_jobs_client_operation_id_idx is
  '幂等重放查找：同一次用户操作的重发必须拿回同一个作业，不重复扣费';