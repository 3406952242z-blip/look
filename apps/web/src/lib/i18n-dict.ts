/**
 * zh -> en dictionary keyed by the exact Chinese source string.
 * Keep entries verbatim — t() looks them up as-is.
 */
/** en source -> zh (for upstream English copy when the user picks Chinese) */
export const ZH_DICT: Record<string, string> = {
  // ---- home example browser (36 seed case titles) ----
  "Design pixel-perfect web interface.": "设计像素级精准的网页界面",
  "Solve a complex math problem on the white board.":
    "在白板上解一道复杂数学题",
  "Make a classic superhero comic strip.": "创作一段经典超级英雄连环漫画",
  "Make your own wizard newspaper.": "做一份属于你的巫师报纸",
  "Generate professional engineering drawings.": "生成专业的工程制图",
  "Put your logo on everything.": "把你的 Logo 放到一切物料上",
  "Design a Bauhaus-inspired poster.": "设计一张包豪斯风格海报",
  "Design a ceramic dinnerware set.": "设计一套陶瓷餐具",
  "Design new pieces for a jewelry collection.": "为珠宝系列设计新款单品",
  "Generate packaging design variations.": "生成多款包装设计方案",
  "Experiment with furniture design.": "尝试家具设计",
  "Brainstorm beautiful interiors.": "头脑风暴漂亮的室内设计",
  "Generate logo options.": "生成多款 Logo 方案",
  "Design branded merch for your coffee shop.": "为咖啡店设计品牌周边",
  "Put your logo on a cap.": "把 Logo 印在帽子上",
  "Generate outdoor mockups for your design.": "为你的设计生成户外样机图",
  "Emotional storytelling for your brand.": "为品牌讲一个有情绪的故事",
  "Make a stunning holiday campaign for your brand.":
    "为品牌打造惊艳的节日营销",
  "From sketch to endless illustration styles.": "从草图到无限插画风格",
  "Turn your photo into an ink drawing.": "把照片变成水墨画",
  "Make surrealist art.": "创作超现实主义艺术",
  "Generate seamless patterns for your project.": "为项目生成无缝纹理图案",
  "Illustrate a photo in your signature style.": "用你的招牌风格为照片插画",
  "Expand your illustration.": "扩展你的插画画面",
  "Show your clothing on a model.": "让模特展示你的服装",
  "Generate new angles for your clothing.": "为服装生成新拍摄角度",
  "Turn quick snapshots into polished product photos.":
    "把随手快照变成精致产品图",
  "Style your product for social media.": "为社交媒体打造产品风格图",
  "Show your product in a lifestyle scene.": "把产品放进生活场景中展示",
  "Generate ad graphics for your product.": "为产品生成广告图",
  "Turn product photos into 360\\u00b0 videos.": "把产品图变成 360° 展示视频",
  "Turn static ads into scroll-stopping animations.":
    "把静态广告变成让人停下滑动的动画",
  "Have your model walk.": "让模特走起来",
  "Generate shortform videos with Sora, sound on.":
    "用 Sora 生成带声音的短视频",
  "Generate professional animation with Veo, sound on.":
    "用 Veo 生成专业动画（含声音）",
  "Generate cinematic footage.": "生成电影感素材",
  // example-browser category labels
  Featured: "精选",
  Design: "设计",
  Video: "视频",
  "E-Commerce": "电商",
  Poster: "海报",
  Branding: "品牌",
  Illustration: "插画",
  Ecommerce: "电商",
  Commerce: "电商",
  "Brand Kit": "品牌套件",
  BETA: "测试版",
  "New Kit": "新建套件",
  "No brand kits yet": "还没有品牌套件",
  "Create Brand Kit": "创建品牌套件",
  "Create a brand kit to keep your colors, fonts, and logos organized.":
    "创建品牌套件，把你的颜色、字体和 Logo 管理起来。",
  Projects: "项目",
  Retry: "重试",
  "Failed to load data. Please try again.": "数据加载失败，请重试。",
  "Sign out": "退出登录",
};

export const EN_DICT: Record<string, string> = {
  // ---- App shell / sidebar ----
  Home: "Home",
  Projects: "Projects",
  "Brand Kit": "Brand Kit",
  Skills: "Skills",
  Settings: "Settings",
  跳到主内容: "Skip to main content",

  // ---- Home ----
  创造力的边界不止是星辰大海:
    "Creativity's boundary is more than stars and seas",
  "你的 AI 设计助手，从想法到作品":
    "Your AI design assistant, from idea to artwork",
  "让 Look 帮你设计...": "Let Look design for you...",
  最近项目: "Recent projects",
  查看全部: "View all",
  新建项目: "New project",
  更新于: "Updated",
  灵感发现: "Discover",
  "点击卡片会把案例的完整提示词填进输入框，你可以直接改、补充细节或原样发送。":
    "Click a card to drop the case brief into the composer — edit it, add detail, or send as-is.",
  全部: "All",
  品牌设计: "Branding",
  海报与广告: "Posters & Ads",
  插画: "Illustration",
  UI设计: "UI Design",
  角色设计: "Character Design",
  影片与分镜: "Video & Storyboard",
  Design: "Design",
  Branding: "Branding",
  Illustration: "Illustration",
  "E-Commerce": "E-Commerce",
  Video: "Video",
  Agent: "Agent",

  // ---- Settings ----
  "模型服务 · 我的 API": "Models · My API",
  Profile: "Profile",
  Billing: "Billing",
  Usage: "Usage",
  界面语言: "Interface language",
  语言: "Language",
  中文: "中文",
  英文: "English",

  // ---- My API section ----
  "我的 API（自带模型）": "My API (bring your own model)",
  生图已启用: "Image key active",
  "配置你自己的 OpenAI 兼容接口（如 OpenAI / 趣鸭 / 中转站）。配置后生图走你的 key，不消耗平台积分。留空则继续使用平台默认。":
    "Configure your own OpenAI-compatible endpoint (OpenAI, relays, etc.). Generation then uses your key and never consumes platform credits. Leave empty to keep the platform default.",
  "生图 API 地址": "Image API base URL",
  "生图 API Key": "Image API key",
  "已配置（输入新值可覆盖）": "Configured (type a new value to replace)",
  生图模型名: "Image model name",
  "Agent API 地址（预留）": "Agent API base URL (reserved)",
  "Agent API Key（预留）": "Agent API key (reserved)",
  "Agent 模型名（预留）": "Agent model name (reserved)",
  保存配置: "Save config",
  "清除生图 Key": "Clear image key",
  已保存: "Saved",
  加载失败: "Failed to load",
  "加载中…": "Loading…",

  // ---- Chat sidebar ----
  "New Chat": "New Chat",
  "连接已断开，正在重连...": "Disconnected, reconnecting…",
  随心输入: "Type anything…",
  停止生成: "Stop generating",
  发送: "Send",
  "今天一起创作点什么？": "What shall we create today?",
  Hi: "Hi",

  // ---- Canvas toolbar / dialogs ----
  "项目风格设定（Agent 生成时自动遵守）":
    "Project style (applied automatically by the agent)",
  风格: "Style",
  升级: "Upgrade",
  "AI 编辑图片": "AI image editor",
  局部重绘: "Inpaint",
  扩图: "Outpaint",
  换背景: "Replace background",
  "描述选中区域要变成什么，如：换成海边的背景":
    "Describe what the selection should become, e.g. a seaside background",
  "描述要向四周延展的内容，如：延续复古胶片质感的街景":
    "Describe what to extend outward, e.g. continue the vintage film street scene",
  "描述新背景，如：换成深色影棚背景，保持主体不变":
    "Describe the new background, e.g. a dark studio backdrop, keep the subject unchanged",
  生成图片: "Generate image",
  添加文字: "Add text",
  上传图片: "Upload image",
  应用模板: "Apply template",
  "描述画面，回车快速生成图片…": "Describe the scene, press Enter to generate…",
  "正在生成图片…": "Generating image…",
  图片已添加到画布: "Image added to canvas",
  图片已上传到画布: "Image uploaded to canvas",
  "生成失败，请重试": "Generation failed, please retry",
  上传失败: "Upload failed",
  请先选中要存为模板的元素: "Select the elements to save as a template first",
  "还没有模板。在画布上选中若干元素，点右上角工具条的「模板」按钮保存。":
    "No templates yet. Select elements on the canvas and use the template button in the top-right toolbar.",
  删除模板: "Delete template",
  "AI Image": "AI Image",
  "AI Video": "AI Video",
  把选中元素存为模板: "Save selection as template",

  // ---- Landing page ----
  开始创作: "Start creating",
  查看案例: "Explore cases",
  功能: "Features",
  案例: "Cases",
  定价: "Pricing",
  "让创意，自由生长": "Let creativity grow freely",
  创造力的边界: "Creativity's boundary",
  不止是星辰大海: "is more than stars and seas",
  "从灵感到作品，Look 是你的 AI 设计伙伴。智能理解你的创意意图，生成专业级设计，让每一个想法都能成为现实。":
    "From idea to artwork, Look is your AI design partner. It understands your creative intent and produces professional designs — turning every thought into reality.",
  "WHERE IDEAS BECOME REALITY": "WHERE IDEAS BECOME REALITY",
  "AI-Powered Creative Design": "AI-Powered Creative Design",

  // ---- Auth ----
  "Welcome back": "Welcome back",
  "Sign in to continue where your workspace left off.":
    "Sign in to continue where your workspace left off.",
  "Sign in to your workspace": "Sign in to your workspace",
  Email: "Email",
  Password: "Password",
  "Sign in": "Sign in",
  "Use login link instead": "Use a login link instead",
  "Continue with Google": "Continue with Google",
  "Need an account?": "Need an account?",
  "Create one": "Create one",

  // ---- Generic ----
  保存: "Save",
  取消: "Cancel",
  删除: "Delete",
  确定: "Confirm",
  重试: "Retry",
  "自用版：积分无限，无需订阅。":
    "Self-hosted: unlimited credits, no subscription needed.",
  "当前部署已关闭付费与订阅，所有模型可直接使用。":
    "Billing is disabled in this deployment — every model is ready to use.",
  复制: "Copy",
  下载: "Download",
  关闭: "Close",
};
