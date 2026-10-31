import { z } from "zod";

export const communityProfileSchema = z.object({
  id: z.string().min(1),
  displayName: z.string(),
  email: z.string().optional(),
  bio: z.string(),
  avatarUrl: z.string().url().nullable(),
  publicSlug: z.string().nullable(),
  isPublic: z.boolean(),
});
export type CommunityProfile = z.infer<typeof communityProfileSchema>;

export const publicWorkSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  title: z.string(),
  imageUrl: z.string().url(),
  description: z.string(),
  projectId: z.string().nullable(),
  isPublic: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PublicWork = z.infer<typeof publicWorkSchema>;

export const communityProfileUpdateRequestSchema = z
  .object({
    displayName: z.string().trim().min(1).max(100).optional(),
    bio: z.string().trim().max(2000).optional(),
    avatarUrl: z.string().url().nullable().optional(),
    publicSlug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{2,39}$/)
      .nullable()
      .optional(),
    isPublic: z.boolean().optional(),
  })
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one field is required",
  );
export type CommunityProfileUpdateRequest = z.infer<
  typeof communityProfileUpdateRequestSchema
>;

export const publicWorkRequestSchema = z.object({
  title: z.string().trim().min(1).max(160),
  imageUrl: z.string().url(),
  description: z.string().trim().max(2000).optional(),
  projectId: z.string().uuid().nullable().optional(),
  isPublic: z.boolean().optional(),
});
export type PublicWorkRequest = z.infer<typeof publicWorkRequestSchema>;

export const inspirationCaptureRequestSchema = z.object({
  url: z.string().url().max(2000),
});
export type InspirationCaptureRequest = z.infer<
  typeof inspirationCaptureRequestSchema
>;

export const inspirationItemSchema = z.object({
  id: z.string().min(1),
  sourceUrl: z.string().url(),
  sourceKind: z.enum(["image", "webpage"]),
  title: z.string(),
  imageUrl: z.string().url().nullable(),
  description: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type InspirationItem = z.infer<typeof inspirationItemSchema>;

export const exploreSkillSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  category: z.string(),
  author: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  isFeatured: z.boolean(),
});
export type ExploreSkill = z.infer<typeof exploreSkillSchema>;

export const exploreResponseSchema = z.object({
  skills: z.array(exploreSkillSchema),
  works: z.array(publicWorkSchema),
  counts: z.object({ skills: z.number(), works: z.number() }),
});
export type ExploreResponse = z.infer<typeof exploreResponseSchema>;

export const skillStartRequestSchema = z.object({
  action: z.enum(["canvas", "brief"]).default("canvas"),
  values: z.record(z.string(), z.string()).default({}),
});
export type SkillStartRequest = z.infer<typeof skillStartRequestSchema>;

export const skillBriefSchema = z.object({
  skill: z.object({ slug: z.string(), name: z.string() }),
  inputs: z.record(z.string(), z.string()),
  outputs: z.array(z.string()),
  examples: z.array(z.string()),
  prompt: z.string(),
});
export type SkillBrief = z.infer<typeof skillBriefSchema>;
