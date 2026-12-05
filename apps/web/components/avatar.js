/** Discord avatar (hash stored on the user row) with the default avatar as fallback. */
export function avatarSrc(id, hash, size = 64) {
  if (hash) return `https://cdn.discordapp.com/avatars/${id}/${hash}.png?size=${size}`;
  let index = 0;
  try {
    index = Number((BigInt(id) >> 22n) % 6n);
  } catch {
    index = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
}

export function Avatar({ id, hash, size = 32, alt = '' }) {
  return (
    // biome-ignore lint/performance/noImgElement: remote Discord CDN avatars, no optimization needed
    <img
      src={avatarSrc(id, hash, size * 2)}
      alt={alt}
      width={size}
      height={size}
      className="shrink-0 rounded-full bg-panel-2"
      loading="lazy"
    />
  );
}
