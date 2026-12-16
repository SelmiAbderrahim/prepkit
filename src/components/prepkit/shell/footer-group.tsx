"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/** Tailwind `lg`: the footer shows every group as an open column from here. */
const DESKTOP_QUERY = "(min-width: 1024px)";

/**
 * Prompt 70 P1-1 (budget): a footer link as data, so the flight payload
 * carries the label and target instead of an element tree per link.
 * `plain` renders a document link (`<a>`): query-string and `mailto:`
 * targets; the rest are client links without prefetch.
 */
export type FooterLinkData = { href: string; label: string; plain?: true };

/** Every footer link keeps a 44px target (`.pk-footer-link`). */
function FooterLinkItem({ link }: { link: FooterLinkData }) {
  return (
    <li>
      {link.plain ? (
        <a href={link.href} className="pk-footer-link">
          {link.label}
        </a>
      ) : (
        <Link prefetch={false} href={link.href} className="pk-footer-link">
          {link.label}
        </Link>
      )}
    </li>
  );
}

/**
 * One footer link group. Phones get a closed accordion so the footer stays
 * short; desktops get an always-open column whose summary is inert. The
 * server renders it open, so the links work without JavaScript and wide
 * screens never shift on hydration.
 */
export function FooterGroup({
  id,
  title,
  links,
  more,
}: {
  id: string;
  title: string;
  links: FooterLinkData[];
  /** Links behind the column's "More" disclosure. */
  more?: { label: string; links: FooterLinkData[] };
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const summary = details.querySelector("summary");
    const query = window.matchMedia(DESKTOP_QUERY);
    const sync = () => {
      details.open = query.matches;
      if (summary) summary.tabIndex = query.matches ? -1 : 0;
    };
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return (
    <details
      ref={ref}
      open
      onToggle={(event) => {
        // Desktop columns stay open even if the inert summary is activated.
        if (window.matchMedia(DESKTOP_QUERY).matches)
          event.currentTarget.open = true;
      }}
      className="pk-footer-group"
    >
      <summary className="pk-footer-summary list-none">
        <h2 id={id}>{title}</h2>
        <span aria-hidden className="pk-icon pk-icon-chevron-down" />
      </summary>
      <nav aria-labelledby={id} className="pb-3 lg:pb-0">
        <ul className="flex flex-col">
          {links.map((link) => (
            <FooterLinkItem key={link.href} link={link} />
          ))}
          {more?.links.length ? (
            <li>
              <details className="pk-footer-more">
                <summary className="pk-footer-link list-none">
                  {more.label}
                  <span aria-hidden className="pk-icon pk-icon-chevron-down" />
                </summary>
                <ul className="flex flex-col border-s border-pk-line ps-3">
                  {more.links.map((link) => (
                    <FooterLinkItem key={link.href} link={link} />
                  ))}
                </ul>
              </details>
            </li>
          ) : null}
        </ul>
      </nav>
    </details>
  );
}
