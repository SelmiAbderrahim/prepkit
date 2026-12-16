import {
  OriginalQuestionDetailPage,
  type OriginalQuestionProps,
  originalQuestionMetadata,
} from "@/components/prepkit/original-questions/original-question-detail";

/** PrepKit original practice question detail (content-depth, 2026-12-09). */
export const revalidate = 60;
export function generateMetadata(props: OriginalQuestionProps) {
  return originalQuestionMetadata(props);
}
export default function Page(props: OriginalQuestionProps) {
  return <OriginalQuestionDetailPage {...props} />;
}
