import {
  LegalPage,
  type LegalProps,
  legalMetadata,
} from "@/components/prepkit/legal/page";
export async function generateMetadata({ params }: LegalProps) {
  return legalMetadata((await params).locale);
}
export default async function Page({ params }: LegalProps) {
  return LegalPage({ locale: (await params).locale });
}
