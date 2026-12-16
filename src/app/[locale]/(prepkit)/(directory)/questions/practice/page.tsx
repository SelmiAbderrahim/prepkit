import {
  OriginalQuestionIndexPage,
  type OriginalQuestionIndexProps,
  originalQuestionIndexMetadata,
} from "@/components/prepkit/original-questions/original-question-index";

/** PrepKit original practice questions index (content-depth, 2026-12-09). */
export function generateMetadata(props: OriginalQuestionIndexProps) {
  return originalQuestionIndexMetadata(props);
}
export default function Page(props: OriginalQuestionIndexProps) {
  return <OriginalQuestionIndexPage {...props} />;
}
