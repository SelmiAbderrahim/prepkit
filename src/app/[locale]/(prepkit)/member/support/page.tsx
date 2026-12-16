import {
  MemberSupportList,
  type SupportPageProps,
  supportMetadata,
} from "@/components/prepkit/support/pages";
export async function generateMetadata(props: SupportPageProps) {
  return supportMetadata(props, false);
}
export default async function Page(props: SupportPageProps) {
  return MemberSupportList(props);
}
