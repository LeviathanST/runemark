export function defaultProjectName(remote: string): string {
  const raw = remote.trim();
  if (!raw) return "";
  let value = raw;
  if (value.startsWith("local:")) value = value.slice("local:".length);
  value = value.replace(/\/+$/, "");
  value = value.replace(/\.git$/i, "");
  const parts = value.split(/[\\/:]/).filter((part) => part.length > 0);
  const name = parts.length ? parts[parts.length - 1] : "";
  if (name && name !== "." && name !== "..") return name;
  return raw;
}
