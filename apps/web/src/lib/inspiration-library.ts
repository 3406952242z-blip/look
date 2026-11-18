/**
 * 内置灵感库。
 *
 * 为什么不用社区数据：本地版（开源包）没有人在上面发布作品，
 * /api/community/explore 返回 2 条技能、0 条作品 —— 页面看起来"缺东西"。
 * 灵感页必须自带内容，每一张卡都要能直接变成一次真实生成。
 *
 * 每条：分类 + 标题 + 一句话用法 + 可直接提交的提示词。
 * 提示词写具体（主体、构图、光线、色彩、质感、比例），避免空泛形容词。
 */

export interface InspirationCard {
  id: string;
  category: string;
  title: string;
  prompt: string;
  hint: string;
  /**
   * 封面就是这条提示词自己生成出来的图（public/inspiration/<id>.webp）。
   * 不另做「统一风格」的插画 —— 灵感卡的价值是「照着它就能出这个」，
   * 封面必须和提示词是同一件事，否则它只是一张好看的图。
   */
  image: string;
}

export const INSPIRATION_CATEGORIES = [
  "海报",
  "Logo",
  "品牌",
  "电商",
  "社媒",
  "插画",
  "字体",
  "空间",
] as const;

export const INSPIRATION_CARDS: InspirationCard[] = [
  {
    id: "poster-film",
    category: "海报",
    title: "电影感单色海报",
    hint: "留白 60%，适合作品集封面",
    prompt:
      "一张极简电影海报：画面左侧 40% 是一个孤独的红色雨伞剪影，右侧 60% 大面积米白留白，画面上方 1/4 处有一条极细的水平分割线，整体只有深墨绿与米白两个色，哑光纸张颗粒质感，无任何文字，3:4 竖版",
    image: "/inspiration/poster-film.webp",
  },
  {
    id: "poster-exhibition",
    category: "海报",
    title: "展览海报 · 几何分割",
    hint: "适合文化类活动",
    prompt:
      "当代艺术展览海报：画面被一条对角线分成两块，上半是米色纸面，下半是低饱和赭石色块，色块内一个极简圆形与一条弧线交叉，几何精确、边缘锐利、平涂无渐变，无文字，A2 竖版比例",
    image: "/inspiration/poster-exhibition.webp",
  },
  {
    id: "poster-music",
    category: "海报",
    title: "唱片封面式排版",
    hint: "中心对称，强视觉冲击",
    prompt:
      "唱片封面：正中心一个直径占画面 55% 的深蓝色实心圆，圆心叠加一枚细线白色同心圆环，背景为暖灰纸色，四个角各有极小的印刷定位标记，平涂、无阴影、无渐变、无文字，1:1 方形",
    image: "/inspiration/poster-music.webp",
  },
  {
    id: "logo-wordmark",
    category: "Logo",
    title: "极简字标（黑白）",
    hint: "命名后改文字即可",
    prompt:
      "极简品牌字标设计，纯黑白：左侧一个几何符号（两个圆与一条直线的组合），右侧横排中文品牌名「山间」，思源黑体加粗、字间距略紧，符号与文字等高、间距等于字高的 15%，纯白背景，矢量平涂，无阴影无渐变",
    image: "/inspiration/logo-wordmark.webp",
  },
  {
    id: "logo-emblem",
    category: "Logo",
    title: "圆形徽章标志",
    hint: "餐饮 / 手作品牌",
    prompt:
      "圆形徽章式标志，单色墨绿：外圈一道 2px 细线圆环，内部是一个抽象的麦穗与碗的组合图形，图形居中占内圆 62%，负空间干净，纯白背景，矢量平涂，无渐变无立体效果",
    image: "/inspiration/logo-emblem.webp",
  },
  {
    id: "logo-negative",
    category: "Logo",
    title: "负空间图形",
    hint: "科技 / 咨询",
    prompt:
      "负空间标志：一个实心方形中镂空出一个向内收拢的箭头形状，镂空部分与方形边缘之间保留 8% 的间隙，单色深灰，纯白背景，几何精确，平涂矢量，无文字",
    image: "/inspiration/logo-negative.webp",
  },
  {
    id: "brand-identity",
    category: "品牌",
    title: "品牌基础色卡",
    hint: "定色后再延展应用",
    prompt:
      "品牌视觉基础展示：四块等宽竖向色条并排铺满画面，颜色依次为 #0F1E28 深墨蓝、#C9A96E 琥珀金、#F2EDE4 米白、#7B8FA1 灰蓝，色条边缘锐利、平面、无渐变无纹理，下方留 15% 纯白空白，横版 16:9",
    image: "/inspiration/brand-identity.webp",
  },
  {
    id: "brand-packaging",
    category: "品牌",
    title: "包装样机 · 极简罐",
    hint: "茶叶 / 咖啡 / 香氛",
    prompt:
      "极简圆柱形茶罐包装：哑光米白色罐身、顶部一圈 3mm 琥珀金细边，正面只有一个居中的小型几何标记与两行极细的中文标签，背景为浅灰水泥台面，柔和顶光、干净投影，产品摄影质感，1:1",
    image: "/inspiration/brand-packaging.webp",
  },
  {
    id: "brand-menu",
    category: "品牌",
    title: "餐厅菜单版式",
    hint: "双栏，可改成自家菜品",
    prompt:
      "一张极简餐厅菜单版式：A4 竖版，米白纸张，顶部居中是两行衬线中文标题，正文分左右两栏、每栏 8 行菜品与价格，行距宽松，栏目之间一条极细竖线分隔，页脚居中小字，整体只有黑色油墨，无图片，印刷质感",
    image: "/inspiration/brand-menu.webp",
  },
  {
    id: "ecom-product",
    category: "电商",
    title: "产品主图 · 纯白底",
    hint: "直接上架用",
    prompt:
      "电商产品主图：一支哑光黑色圆柱形保温杯，正面垂直居中，纯白无缝背景，柔和三灯布光、杯身有一条细高光，底部极浅渐隐投影，产品占画面高度 72%，无文字无道具，1:1 正方形",
    image: "/inspiration/ecom-product.webp",
  },
  {
    id: "ecom-flatlay",
    category: "电商",
    title: "平铺俯拍组合",
    hint: "套装 / 礼盒",
    prompt:
      "俯拍平铺：米白亚麻布背景上，居中摆放一个哑光陶罐，周围对称散布三片干橙片与一小枝尤加利，全部平躺无阴影交叠，柔和自然光，色调暖米色，构图留白均匀，1:1",
    image: "/inspiration/ecom-flatlay.webp",
  },
  {
    id: "ecom-detail",
    category: "电商",
    title: "材质特写",
    hint: "详情页第二屏",
    prompt:
      "微距材质特写：拉丝金属表面与哑光皮革交接的边缘，浅景深，侧逆光勾出金属细纹，焦点落在交界线，色调冷灰，无文字，16:9 横版",
    image: "/inspiration/ecom-detail.webp",
  },
  {
    id: "social-square",
    category: "社媒",
    title: "小红书封面 · 大字标题",
    hint: "留出标题区，AI 不出字",
    prompt:
      "社媒封面底图：上下分栏，上 65% 是一片柔和渐变的暖米色墙面，右下角有一个极简的小型绿植剪影，下 35% 为纯色预留标题区（浅米白），画面干净、无文字、无人物，3:4 竖版",
    image: "/inspiration/social-square.webp",
  },
  {
    id: "social-carousel",
    category: "社媒",
    title: "轮播内页 · 图形化数据",
    hint: "配文时用",
    prompt:
      "轮播图第 2 页：米白背景，画面中央一个由 5 根不同高度的竖向圆角柱组成的抽象图表，柱子只有深墨绿一色，柱间距均匀，左上角留出 20% 空区，极简、平涂、无文字，1:1",
    image: "/inspiration/social-carousel.webp",
  },
  {
    id: "social-avatar",
    category: "社媒",
    title: "头像 · 单一符号",
    hint: "个人 IP / 账号",
    prompt:
      "社交媒体头像：正中心一个几何化的猫头轮廓剪影，用两个圆和一条弧线构成，深墨绿实心填充，背景为米白色，图形占画幅 55%，四周留白均匀，平涂无渐变，1:1",
    image: "/inspiration/social-avatar.webp",
  },
  {
    id: "illus-editorial",
    category: "插画",
    title: "编辑插画 · 双色",
    hint: "文章配图",
    prompt:
      "编辑类扁平插画：一个人坐在倾斜的椅子上阅读，只用深墨绿与米白两色，人物与家具由几何色块构成、无描边、无渐层，背景大面积留白并有一条细水平线，构图偏上，横版 16:9",
    image: "/inspiration/illus-editorial.webp",
  },
  {
    id: "illus-scene",
    category: "插画",
    title: "城市角落速写",
    hint: "带情绪的空镜",
    prompt:
      "极简场景插画：雨天的老式街角书店，落地窗透出暖黄灯光，只有三栋楼的轮廓与五条雨丝，色板为深蓝、暖黄、灰白，平涂块面、无细节堆叠、安静氛围，4:5 竖版",
    image: "/inspiration/illus-scene.webp",
  },
  {
    id: "illus-pattern",
    category: "插画",
    title: "无缝图案",
    hint: "包装 / 布料延展",
    prompt:
      "无缝重复图案：以 60 度网格排布的小型几何叶片，两种深浅不同的灰绿色交替，留白节奏均匀，边缘可无缝拼接，平涂无描边无阴影，1:1",
    image: "/inspiration/illus-pattern.webp",
  },
  {
    id: "type-poster",
    category: "字体",
    title: "中文排版实验",
    hint: "大字号 + 强对比",
    prompt:
      "汉字排版实验海报：画面中央竖排四个巨大汉字「山水之间」，字体为粗宋、字距极紧、占画面高度 80%，字与字之间穿插一条极细横线，其余全部留白，黑白两色，印刷质感，3:4 竖版",
    image: "/inspiration/type-poster.webp",
  },
  {
    id: "type-grid",
    category: "字体",
    title: "网格版式练习",
    hint: "信息层级清晰",
    prompt:
      "瑞士风格网格版式：12 栏网格清晰可见，左上放一段三行小字段落，右下放一个占 4 栏的粗体标题块，中间用一条极细横线贯穿，只有黑灰两色，纸面质感，A4 竖版，无图片",
    image: "/inspiration/type-grid.webp",
  },
  {
    id: "type-number",
    category: "字体",
    title: "数字海报",
    hint: "活动 / 倒计时",
    prompt:
      "数字主题海报：画面上半部分一个巨大的数字「24」，超粗无衬线体、占画面宽度 70%，数字内部填充低饱和琥珀色，下半部分两行小字与一条细线，米白背景，平涂，3:4",
    image: "/inspiration/type-number.webp",
  },
  {
    id: "space-interior",
    category: "空间",
    title: "极简空间效果图",
    hint: "室内 / 展厅提案",
    prompt:
      "极简室内效果图：一间 4×5 米的小型茶室，一侧是米色微水泥墙、另一侧是浅木格栅，正中央一张低矮石台与一株枯枝，地面浅灰自流平，自然侧光从左侧进入、影子柔和，冷灰调，无人物，16:9",
    image: "/inspiration/space-interior.webp",
  },
  {
    id: "space-exhibition",
    category: "空间",
    title: "展陈装置概念",
    hint: "品牌快闪",
    prompt:
      "展厅装置概念图：一个由 40 根等距竖向白色细杆构成的弧形阵列，地面镜面反射其倒影，顶部有柔和条形光带，整体只有白与浅灰，氛围安静、未来感但克制，16:9",
    image: "/inspiration/space-exhibition.webp",
  },
  {
    id: "space-signage",
    category: "空间",
    title: "门店导视",
    hint: "落地物料",
    prompt:
      "门店导视牌效果：一块竖向立牌立于浅灰水泥墙前，牌面米白、上面只有一个极简箭头符号与一行小字，地面有柔和投影，侧光，克制、干净，3:4 竖版，无人物",
    image: "/inspiration/space-signage.webp",
  },
];
