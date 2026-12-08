-- 统一内置技能的 author 品牌名。
-- 早期种子（20260331000000 / 20260403000001）写的是 'loomic'，
-- 与仓库对外的品牌名 Look 不一致，技能卡上会显示「loomic·官方」。
-- anthropic / unknown 等真实来源保持不变。
UPDATE skills SET author = 'Look' WHERE author = 'loomic';
