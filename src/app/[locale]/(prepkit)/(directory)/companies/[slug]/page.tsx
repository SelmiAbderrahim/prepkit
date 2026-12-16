import { directoryMemberSlots } from "@/components/prepkit/detail/directory-members";
import {
  DirectoryPage,
  type DirectoryProps,
  directoryMetadata,
} from "@/components/prepkit/directory-page";

export const revalidate = 60;
export function generateMetadata(props: DirectoryProps) {
  return directoryMetadata("company", props);
}
export default function Page(props: DirectoryProps) {
  return (
    <DirectoryPage {...props} family="company" members={directoryMemberSlots} />
  );
}
