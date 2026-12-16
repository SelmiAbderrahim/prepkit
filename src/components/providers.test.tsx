// @vitest-environment node
//
// `next-themes` only emits the `nonce` attribute during a server render
// (`typeof window === "undefined"`) — on the client it writes an empty string
// so hydration cannot mismatch. jsdom defines `window`, so asserting on the
// real attribute requires the node environment.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ClientMessages, Providers } from "./providers";

const NONCE = "TESTnonce0123456789ab==";

describe("Providers", () => {
  it("stamps the CSP nonce on the next-themes pre-paint script", () => {
    // That script sets the theme class on <html> before first paint. Under
    // the strict `script-src` it is the one inline script Next does not
    // nonce for us, so without this the app renders in the wrong theme and
    // then flips.
    const html = renderToStaticMarkup(
      <Providers nonce={NONCE}>
        <span>content</span>
      </Providers>,
    );

    expect(html).toContain(`nonce="${NONCE}"`);
    expect(html).toContain("<span>content</span>");
  });

  it("emits no nonce attribute when the middleware issued none", () => {
    const html = renderToStaticMarkup(
      <Providers>
        <span>content</span>
      </Providers>,
    );

    // `nonce=""` would match no policy and reads as an attempted bypass in a
    // violation report; absent is the honest state.
    expect(html).not.toContain("nonce=");
  });

  it("renders the dedicated client message provider boundary", () => {
    const html = renderToStaticMarkup(
      <ClientMessages locale="en" messages={{ common: { ok: "Okay" } }}>
        <span>localized child</span>
      </ClientMessages>,
    );
    expect(html).toContain("localized child");
  });
});
