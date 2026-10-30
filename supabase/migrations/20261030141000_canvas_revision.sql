-- 画布写入的乐观锁。
--
-- 现状是"整行读 → 内存里改 → 整行写回"，两个写者（agent 插图 / 用户自动保存 /
-- 另一台设备）之间没有任何互斥：后写者整份覆盖前写者，丢的是一整批元素。
-- 库里最大一行 content 已经 8.3MB，被覆盖一次就是整份文档回退。
--
-- 加一个 revision 计数器：写入时带 where revision = <读到的值>，0 行更新即说明别人先改了，
-- 调用方重读再试。

alter table public.canvases
  add column if not exists revision bigint not null default 0;

-- 任何 update 自动 +1，避免调用方忘了维护
create or replace function private.bump_canvas_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := coalesce(old.revision, 0) + 1;
  return new;
end;
$$;

drop trigger if exists canvases_bump_revision on public.canvases;
create trigger canvases_bump_revision
  before update on public.canvases
  for each row execute function private.bump_canvas_revision();
