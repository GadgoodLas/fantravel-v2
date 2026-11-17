// Photo de profil, ou initiale si absente.
export function Avatar({ name, image, size = 40 }: { name: string; image: string | null; size?: number }) {
  if (image) {
    return (
      <img
        src={image}
        alt=""
        referrerPolicy="no-referrer"
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="grid shrink-0 place-items-center rounded-full bg-night-3 font-semibold text-sky"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {(name || '?').trim().slice(0, 1).toUpperCase()}
    </span>
  );
}
