import { PublicProfileView } from "@/components/public-profile-view";

/**
 * Next 15 hands route params to the page as a Promise. Declaring `params: { slug }` on a
 * client page compiled, then read undefined at runtime — so the slug is awaited here and
 * passed down as a plain string.
 */
export default async function PublicProfilePage({
  params,
}: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PublicProfileView slug={slug} />;
}
