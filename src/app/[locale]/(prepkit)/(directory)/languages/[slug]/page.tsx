import {
  DirectoryPage,
  type DirectoryProps,
  directoryMetadata,
} from "@/components/prepkit/directory-page";

export const revalidate = 60;
export function generateMetadata(props: DirectoryProps) {
  return directoryMetadata("language", props);
}
export default function Page(props: DirectoryProps) {
  return <DirectoryPage {...props} family="language" />;
}
