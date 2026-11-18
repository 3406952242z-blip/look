-- 收藏数自动维护：skill_favorites 的 insert/delete 直接回写 skills.favorite_count。
-- 服务端不再需要「先查后写」两步，也不会有人漏更新——收藏动作有且只有这两条路径。
create or replace function public.sync_skill_favorite_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.skills
       set favorite_count = coalesce(favorite_count, 0) + 1
     where id = new.skill_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.skills
       set favorite_count = greatest(coalesce(favorite_count, 0) - 1, 0)
     where id = old.skill_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_skill_favorite_count on public.skill_favorites;
create trigger trg_skill_favorite_count
after insert or delete on public.skill_favorites
for each row execute function public.sync_skill_favorite_count();

-- 历史数据归位：早期没有触发器，列可能停在 0。
update public.skills s
   set favorite_count = coalesce(
     (select count(*) from public.skill_favorites f where f.skill_id = s.id), 0
   );