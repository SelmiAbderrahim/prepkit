import {
  FlashcardsPage,
  type FlashcardsProps,
  flashcardsMetadata,
} from "@/components/prepkit/flashcards/flashcards-page";

/**
 * Prompt 68: flashcards over PrepKit-written practice questions. A static
 * segment, so it wins over the `[slug]` question route; no question uses the
 * slug `flashcards`.
 */
export function generateMetadata(props: FlashcardsProps) {
  return flashcardsMetadata(props);
}

export default function Page(props: FlashcardsProps) {
  return <FlashcardsPage {...props} />;
}
