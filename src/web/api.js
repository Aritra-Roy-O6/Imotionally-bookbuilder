export async function request(url, options = {}) {
  const response = await fetch(url, options);
  let result = {};
  try { result = await response.json(); } catch {}
  if (!response.ok) throw new Error(result.error || "The request failed.");
  return result;
}

export function multipart(url, file, fields = {}) {
  const body = new FormData();
  body.append("file", file);
  for (const [key, value] of Object.entries(fields)) body.append(key, String(value));
  return request(url, { method: "POST", body });
}
