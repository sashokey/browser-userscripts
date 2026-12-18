export async function musicRequest(
  endpoint: "next" | "browse" | "player",
  client: { clientName: string; clientVersion: string; platform: string },
  body: { videoId: string } | { browseId: string },
  signal: AbortSignal,
): Promise<unknown> {
  signal.throwIfAborted();
  const result = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: { client }, ...body }),
    signal,
  });
  if (!result.ok) return;
  const data: unknown = await result.json();
  signal.throwIfAborted();
  return data;
}
