import {
  type DetailProps,
  ListingDetailPage,
  listingDetailMetadata,
} from "@/components/prepkit/detail/listing-detail";

export const revalidate = 60;
export function generateMetadata(props: DetailProps) {
  return listingDetailMetadata(props);
}
export default function Page(props: DetailProps) {
  return <ListingDetailPage {...props} />;
}
