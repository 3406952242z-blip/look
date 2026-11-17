/**
 * 设计站清单 —— 探索页「找素材」用的外链目录。
 *
 * 只放真正能出东西的站：灵感站负责方向，配色/字体站负责把方向变成可执行的参数。
 * 每条都写明「来这里找什么」，避免变成一个收藏夹坟场。
 */

export type DesignSiteCategory = "灵感" | "配色" | "字体" | "版式" | "3D/插画" | "产品";

export type DesignSite = {
  id: string;
  name: string;
  url: string;
  category: DesignSiteCategory;
  note: string;
};

export const DESIGN_SITES: DesignSite[] = [
  {
    id: "behance",
    name: "Behance",
    url: "https://www.behance.net/",
    category: "灵感",
    note: "整套品牌视觉看这里，重点看项目里的「排版系统」而不是单张图",
  },
  {
    id: "dribbble",
    name: "Dribbble",
    url: "https://dribbble.com/",
    category: "灵感",
    note: "小的视觉亮点，适合找图标风格与卡片质感",
  },
  {
    id: "awwwards",
    name: "Awwwards",
    url: "https://www.awwwards.com/",
    category: "版式",
    note: "网页版式的天花板，看栅格与留白节奏",
  },
  {
    id: "pinterest",
    name: "Pinterest",
    url: "https://www.pinterest.com/",
    category: "灵感",
    note: "搜「品牌视觉 / poster layout」找整套氛围参考",
  },
  {
    id: "cosmos",
    name: "Cosmos",
    url: "https://www.cosmos.so/",
    category: "灵感",
    note: "编辑级审美，适合找安静、克制的构图",
  },
  {
    id: "are-na",
    name: "Are.na",
    url: "https://www.are.na/",
    category: "灵感",
    note: "设计师的私人素材墙，适合挖冷门参考",
  },
  {
    id: "coolors",
    name: "Coolors",
    url: "https://coolors.co/",
    category: "配色",
    note: "直接出十六进制，复制进提示词的配色栏",
  },
  {
    id: "huemint",
    name: "Huemint",
    url: "https://huemint.com/",
    category: "配色",
    note: "给品牌生成成套配色，注意它导出的是色值不是图",
  },
  {
    id: "fonts-in-use",
    name: "Fonts In Use",
    url: "https://fontsinuse.com/",
    category: "字体",
    note: "看真实落地场景里的字体搭配，比字体站有用",
  },
  {
    id: "typewolf",
    name: "Typewolf",
    url: "https://www.typewolf.com/",
    category: "字体",
    note: "字体对与字号层级，落地页排版参考",
  },
  {
    id: "godly",
    name: "Godly",
    url: "https://godly.website/",
    category: "产品",
    note: "筛选过的产品站，重点看首屏信息密度",
  },
  {
    id: "savee",
    name: "Savee",
    url: "https://savee.it/",
    category: "3D/插画",
    note: "3D 与插画质感的参考库，找材质与光",
  },
];

export const DESIGN_SITE_CATEGORIES: (DesignSiteCategory | "全部")[] = [
  "全部",
  "灵感",
  "配色",
  "字体",
  "版式",
  "3D/插画",
  "产品",
];