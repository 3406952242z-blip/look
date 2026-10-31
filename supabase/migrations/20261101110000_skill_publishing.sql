-- Publishing skills: our own registry can now be a marketplace, not just a shelf of shipped skills.
--
-- The existing marketplace installs packages from skills.sh (an external npm registry). What it could
-- not do is the reverse: a skill someone wrote in their own workspace had no way to reach another
-- workspace. These columns make a skill distributable, and the install counter makes "is this worth
-- installing" answerable.

ALTER TABLE public.skills
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;

ALTER TABLE public.skills
  ADD COLUMN IF NOT EXISTS published_at timestamptz;

ALTER TABLE public.skills
  ADD COLUMN IF NOT EXISTS install_count integer NOT NULL DEFAULT 0;

-- 记录"这份技能是从谁那儿装的"，便于作者后续更新时提示有新版
ALTER TABLE public.skills
  ADD COLUMN IF NOT EXISTS forked_from uuid REFERENCES public.skills(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS skills_public_idx
  ON public.skills (published_at DESC)
  WHERE is_public;

-- 已发布的技能对所有登录用户可读（否则别人看不到，市场就是空的）
DROP POLICY IF EXISTS skills_public_read ON public.skills;
CREATE POLICY skills_public_read ON public.skills
  FOR SELECT TO authenticated
  USING (is_public = true);

-- 安装计数用 security definer 自增：装的人没有权限改别人那行，
-- 但"被安装了几次"是市场排序的依据，必须由装的动作来写。
CREATE OR REPLACE FUNCTION public.increment_skill_install_count(p_skill_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.skills
     SET install_count = install_count + 1
   WHERE id = p_skill_id AND is_public = true;
$$;

REVOKE ALL ON FUNCTION public.increment_skill_install_count(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.increment_skill_install_count(uuid) TO authenticated;
