export function publicOrigin() {
  const value = process.env.WEB_ORIGIN;
  return value ? new URL(value).origin : undefined;
}
