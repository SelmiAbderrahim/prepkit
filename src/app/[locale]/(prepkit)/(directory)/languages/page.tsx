import {
  DirectoryHub,
  directoryHubMetadata,
} from "@/components/prepkit/directory-hub";

type Props = { params: Promise<{ locale: string }> };

export const revalidate = 60;
export function generateMetadata(props: Props) {
  return directoryHubMetadata("language", props);
}
export default function Page(props: Props) {
  return <DirectoryHub {...props} family="language" />;
}
