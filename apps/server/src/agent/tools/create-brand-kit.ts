import { tool } from "langchain";
import { z } from "zod";

const brandKitAssetSchema = z.object({
  name: z.string().describe("Display name, e.g. '主色' or 'Brand Blue'"),
  hex: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "hex color like #1A2B3C")
    .describe("Hex color code"),
  role: z
    .string()
    .optional()
    .describe("Role: primary / secondary / accent / background / text"),
});

const fontAssetSchema = z.object({
  name: z.string().describe("Display name of the font"),
  family: z.string().describe("Font family name, e.g. 'Inter'"),
  weight: z.string().optional().describe("e.g. '400' or '700'"),
  role: z.string().optional().describe("heading / body / accent"),
});

/**
 * create_brand_kit — let the agent actually CREATE a brand kit in one shot.
 * Previously the agent had no write path here, so "生成一个品牌套件" prompts
 * made it improvise with unrelated tools and appear stuck.
 */
export function createBrandKitCreateTool(deps: {
  createUserClient: (accessToken: string) => any;
}) {
  return tool(
    async (
      input: {
        name: string;
        guidanceText?: string;
        colors?: z.infer<typeof brandKitAssetSchema>[];
        fonts?: z.infer<typeof fontAssetSchema>[];
      },
      config,
    ) => {
      const accessToken = (config as any)?.configurable?.access_token;
      if (!accessToken) {
        return JSON.stringify({ error: "No access token available" });
      }
      const client = deps.createUserClient(accessToken);

      const {
        data: { user },
      } = await client.auth.getUser();
      if (!user) {
        return JSON.stringify({ error: "Not authenticated" });
      }

      const { data: kit, error: kitError } = await client
        .from("brand_kits")
        .insert({
          user_id: user.id,
          name: input.name,
          guidance_text: input.guidanceText ?? null,
          is_default: false,
        })
        .select("id, name")
        .single();

      if (kitError || !kit) {
        return JSON.stringify({
          error: `Failed to create brand kit: ${kitError?.message ?? "unknown"}`,
        });
      }

      const assetRows: any[] = [];
      (input.colors ?? []).forEach((c, i) => {
        assetRows.push({
          kit_id: kit.id,
          asset_type: "color",
          display_name: c.name,
          text_content: c.hex,
          role: c.role ?? null,
          sort_order: i,
        });
      });
      (input.fonts ?? []).forEach((f, i) => {
        assetRows.push({
          kit_id: kit.id,
          asset_type: "font",
          display_name: f.name,
          text_content: f.family,
          role: f.role ?? null,
          sort_order: (input.colors ?? []).length + i,
          metadata: f.weight ? { weight: f.weight } : null,
        });
      });

      if (assetRows.length > 0) {
        const { error: assetsError } = await client
          .from("brand_kit_assets")
          .insert(assetRows);
        if (assetsError) {
          return JSON.stringify({
            kitId: kit.id,
            name: kit.name,
            warning: `Kit created but assets failed: ${assetsError.message}`,
          });
        }
      }

      return JSON.stringify({
        kitId: kit.id,
        name: kit.name,
        colors: (input.colors ?? []).length,
        fonts: (input.fonts ?? []).length,
        note: "Brand kit created. Users can bind it to a project via the 品牌套件 selector on the canvas toolbar.",
      });
    },
    {
      name: "create_brand_kit",
      description:
        "创建一个新的品牌套件（Brand Kit）。当用户要求生成/创建品牌套件、品牌规范时使用：一次调用写入套件名称、设计指导、主色板与字体。只写文字资产；logo 图片请另行用 generate_image 生成后提示用户在品牌套件页上传。",
      schema: z.object({
        name: z
          .string()
          .describe("品牌套件名称，例如 '公司品牌' 或 'XX 视觉规范'"),
        guidanceText: z
          .string()
          .optional()
          .describe("整体设计指导文字：品牌气质、用色原则、排版规则等"),
        colors: z
          .array(brandKitAssetSchema)
          .optional()
          .describe("色板，至少包含主色"),
        fonts: z
          .array(fontAssetSchema)
          .optional()
          .describe("字体方案：标题字体与正文字体"),
      }),
    },
  );
}
