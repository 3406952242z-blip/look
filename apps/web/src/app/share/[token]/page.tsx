import { PublicSharePage } from "../../../components/public-share-page";

export default async function ShareRoute({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PublicSharePage token={token} />;
}
