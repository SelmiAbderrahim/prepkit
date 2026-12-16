/**
 * The person who builds PrepKit, taken from the public GitHub profile
 * github.com/SelmiAbderrahim. The name stays in Latin script in every locale. The photo is that profile's avatar, stored
 * once as a local asset. Nothing here is inferred or invented.
 */
export const LANDING_FOUNDER = {
  name: "Selmi Abderrahim",
  /** Local public path, served by next/image. */
  photo: "/images/founder/selmi-abderrahim.jpg" as `/${string}`,
  /** Public profiles; the labels are service names and stay untranslated. */
  profiles: [
    { label: "GitHub", href: "https://github.com/SelmiAbderrahim" },
    { label: "X", href: "https://x.com/rahim_selmi" },
  ],
} as const;
