import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  const userAgent = request.headers.get("user-agent");

  const bots = [
    "googlebot", "yahoo! slurp", "bingbot", "yandex", "baiduspider",
    "facebookexternalhit", "twitterbot", "rogerbot", "linkedinbot", "embedly",
    "quora link preview", "showyoubot", "outbrain", "pinterest/0.",
    "developers.google.com/+/web/snippet", "slackbot", "vkshare", "w3c_validator",
    "redditbot", "applebot", "whatsapp", "flipboard", "tumblr", "bitlybot",
    "skypeuripreview", "nuzzel", "discordbot", "google page speed", "qwantify",
    "pinterestbot", "bitrix link preview", "xing-contenttabreceiver",
    "chrome-lighthouse", "telegrambot", "oai-searchbot", "chatgpt", "gptbot",
    "perplexity", "claudebot", "amazonbot", "integration-test", "iframely",
  ];

  const IGNORE_EXTENSIONS = [
    ".js", ".css", ".xml", ".less", ".png", ".jpg", ".jpeg", ".gif", ".pdf",
    ".doc", ".txt", ".ico", ".rss", ".zip", ".mp3", ".rar", ".exe", ".wmv",
    ".avi", ".ppt", ".mpg", ".mpeg", ".tif", ".wav", ".mov", ".psd", ".ai",
    ".xls", ".mp4", ".m4a", ".swf", ".dat", ".dmg", ".iso", ".flv", ".m4v",
    ".torrent", ".woff", ".woff2", ".ttf", ".otf", ".eot", ".svg", ".webp",
    ".avif", ".webmanifest",
  ];

  const isBot = !!userAgent && bots.some((bot) => userAgent.toLowerCase().includes(bot.toLowerCase()));
  const isPrerender = request.headers.get("X-Prerender");
  const { pathname, search } = new URL(request.url);
  // `extension` already includes the leading dot (e.g. ".woff2"), or "" for dotless paths.
  const extension = pathname.slice(((pathname.lastIndexOf(".") - 1) >>> 0) + 1).toLowerCase();
  const hasExtension = extension.length > 0;

  // Next.js serves some images without a file extension: the optimizer (/_next/image)
  // and generated icons and link previews, which it links to with a content hash
  // (/blog/post/opengraph-image?c6d9755064864415). Bots need the image, not a page.
  const isNextImage =
    /\/_next\/image\/?$/.test(pathname) ||
    (/\/(icon|apple-icon|opengraph-image|twitter-image)/.test(pathname) && /^\?[0-9a-f]{8,}=?$/.test(search));

  if (isPrerender || !isBot || isNextImage || (hasExtension && IGNORE_EXTENSIONS.includes(extension))) {
    return NextResponse.next();
  }

  const newURL = `http://service.prerender.io/${request.url}`;
  // Forward only an allowlist. Copying every inbound header lets a caller inject
  // Prerender's own control headers - e.g. X-Prerender-Url makes the service
  // render an attacker-chosen URL on your token (open proxy / SSRF). Never
  // forward client X-Prerender-* headers; we set the trusted ones below.
  const newHeaders = new Headers();
  for (const name of ["user-agent", "accept", "accept-language"]) {
    const value = request.headers.get(name);
    if (value) newHeaders.set(name, value);
  }
  newHeaders.set("X-Prerender-Token", process.env.PRERENDER_TOKEN ?? "");
  newHeaders.set("X-Prerender-Int-Type", "NextJS");

  try {
    const res = await fetch(new Request(newURL, { headers: newHeaders, redirect: "manual" }));

    const responseHeaders = new Headers(res.headers);
    responseHeaders.set("X-Redirected-From", request.url);
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("content-length");
    responseHeaders.delete("transfer-encoding");

    const { readable, writable } = new TransformStream();
    if (res.body) res.body.pipeTo(writable);

    return new NextResponse(readable, {
      status: res.status,
      statusText: res.statusText,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.next();
  }
}
