/** The parts of `icon.svg`, the icon of the app, without its background. */
const EYE =
  "M18 256A248.9 248.9 0 0 1 494 256A248.9 248.9 0 0 1 18 256ZM40 256A250.1 250.1 0 0 1 472 256A250.1 250.1 0 0 1 40 256Z";
const LEFT =
  "M263.5 148.3A108 108 0 0 1 326.9 174.5L301.9 203.2A70 70 0 0 0 260.9 186.2ZM337.5 185.1A108 108 0 0 1 363.7 248.5L325.8 251.1A70 70 0 0 0 308.8 210.1ZM363.7 263.5A108 108 0 0 1 337.5 326.9L308.8 301.9A70 70 0 0 0 325.8 260.9ZM326.9 337.5A108 108 0 0 1 263.5 363.7L260.9 325.8A70 70 0 0 0 301.9 308.8ZM248.5 363.7A108 108 0 0 1 185.1 337.5L210.1 308.8A70 70 0 0 0 251.1 325.8ZM174.5 326.9A108 108 0 0 1 148.3 263.5L186.2 260.9A70 70 0 0 0 203.2 301.9Z";
const USED =
  "M148.3 248.5A108 108 0 0 1 174.5 185.1L203.2 210.1A70 70 0 0 0 186.2 251.1ZM185.1 174.5A108 108 0 0 1 248.5 148.3L251.1 186.2A70 70 0 0 0 210.1 203.2Z";

/** The logo. The name is always next to it. */
export function Mark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="8 118 496 276"
      className="w-8 shrink-0 fill-iris"
      fillRule="evenodd"
    >
      <path d={EYE} />
      <path d={LEFT} />
      <path d={USED} className="opacity-35" />
      <rect x="234" y="218" width="44" height="76" className="fill-text" />
    </svg>
  );
}
