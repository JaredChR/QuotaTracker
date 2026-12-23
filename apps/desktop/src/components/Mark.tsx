import icon from "../../icon-small.svg";

/** The logo, from the same file as the icon of the tray. The name is always next to it. */
export function Mark() {
  return <img src={icon} alt="" draggable={false} className="size-6 shrink-0" />;
}
