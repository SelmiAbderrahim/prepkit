import {
  PathPickerPage,
  type PathPickerProps,
  pathPickerMetadata,
} from "@/components/prepkit/path-picker/path-picker-page";

/**
 * Prompt 68: the path picker. A static segment, so it wins over the
 * `[slug]` role and roadmap route; no roadmap or role page may use `start`
 * (checked by `seed:prepkit roadmap-starter-verify`).
 */
export function generateMetadata(props: PathPickerProps) {
  return pathPickerMetadata(props);
}

export default function Page(props: PathPickerProps) {
  return <PathPickerPage {...props} />;
}
