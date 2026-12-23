export interface RenderCardOptions {
  path: string;
  origin?: string;
  key?: string;
}

export interface RenderCardEnv {
  BROWSER?: {
    quickAction: (action: string, options: any) => Promise<any>;
  };
  SITE_ORIGIN?: string;
  CARD_RENDER_SECRET?: string;
}

/**
 * Renders a social card screenshot using Cloudflare Browser Run quickAction.
 * Returns an ArrayBuffer containing the PNG image.
 */
export async function renderCardPng(
  env: RenderCardEnv,
  options: RenderCardOptions
): Promise<ArrayBuffer> {
  if (!env.BROWSER || typeof env.BROWSER.quickAction !== "function") {
    throw new Error("Browser Run binding (env.BROWSER) is not available");
  }

  const origin = (options.origin || env.SITE_ORIGIN || "https://pollingdata.uk").replace(/\/+$/, "");
  const cleanPath = options.path.replace(/^\/+/, "");
  const secret = options.key || env.CARD_RENDER_SECRET || "";

  const queryParams = secret ? `?key=${encodeURIComponent(secret)}` : "";
  const targetUrl = `${origin}/cards/${cleanPath}${queryParams}`;

  let attempts = 0;
  while (attempts < 3) {
    attempts++;
    try {
      const result = await env.BROWSER.quickAction("screenshot", {
        url: targetUrl,
        viewport: {
          width: 1200,
          height: 675,
          deviceScaleFactor: 2
        },
        gotoOptions: {
          waitUntil: "load",
          timeout: 15_000
        }
      });

      if (result instanceof Response) {
        if (!result.ok) {
          const errorText = await result.text().catch(() => "");
          if ((result.status === 429 || errorText.includes("2001") || errorText.toLowerCase().includes("rate limit")) && attempts < 3) {
            await new Promise((r) => setTimeout(r, attempts * 3500));
            continue;
          }
          throw new Error(`Browser Run screenshot failed with HTTP ${result.status}: ${errorText}`);
        }
        return await result.arrayBuffer();
      } else if (result instanceof ArrayBuffer) {
        return result;
      } else if (ArrayBuffer.isView(result)) {
        const view = result as Uint8Array;
        return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
      } else if (result && typeof result === "object" && "screenshot" in result) {
        // In case of snapshot / base64 response object
        const b64 = (result as { screenshot: string }).screenshot;
        const binStr = atob(b64);
        const len = binStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        return bytes.buffer;
      } else {
        throw new Error(`Unexpected result type from env.BROWSER.quickAction: ${typeof result}`);
      }
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      if ((msg.includes("429") || msg.includes("2001") || msg.toLowerCase().includes("rate limit")) && attempts < 3) {
        await new Promise((r) => setTimeout(r, attempts * 3500));
        continue;
      }
      throw new Error(`Failed to render card for '${cleanPath}': ${msg}`);
    }
  }

  throw new Error(`Failed to render card for '${cleanPath}': Max retries exceeded`);
}
