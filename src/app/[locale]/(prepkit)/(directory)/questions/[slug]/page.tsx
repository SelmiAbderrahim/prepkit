import type { DetailProps } from "@/components/prepkit/detail/listing-detail";
import {
  QuestionDetailPage,
  questionDetailMetadata,
} from "@/components/prepkit/detail/question-detail";

export const revalidate = 60;
export function generateMetadata(props: DetailProps) {
  return questionDetailMetadata(props);
}
export default function Page(props: DetailProps) {
  return <QuestionDetailPage {...props} />;
}
