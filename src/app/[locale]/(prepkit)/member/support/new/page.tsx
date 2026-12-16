import {
  NewSupportRequest,
  type SupportPageProps,
  supportMetadata,
} from "@/components/prepkit/support/pages";
export async function generateMetadata(props: SupportPageProps) {
  return supportMetadata(props, true);
}
export default async function Page(props: SupportPageProps) {
  return NewSupportRequest(props);
}
