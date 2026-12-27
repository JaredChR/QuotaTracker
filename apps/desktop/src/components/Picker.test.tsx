import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { initI18n } from "../i18n";
import { DatePicker, TimePicker } from "./Picker";

const onChange = vi.fn();
let box: HTMLElement;
// jsdom has no popovers, so the test says what a browser would say.
const toggle = (newState: string) => {
  box.style.display = newState === "open" ? "block" : "";
  fireEvent(box, Object.assign(new Event("toggle"), { newState }));
};
const open = () => {
  const id = screen.getByRole("button").getAttribute("popovertarget") ?? "";
  box = document.getElementById(id) ?? document.body;
  box.hidePopover = () => {
    toggle("closed");
  };
  toggle("open");
};
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? box, { key });
const focused = () => document.activeElement?.getAttribute("aria-label");

beforeEach(async () => {
  onChange.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
  await initI18n("en");
});
afterEach(cleanup);

it("moves through the days and months with the keyboard", () => {
  render(<DatePicker label="Day" value="2027-01-31" onChange={onChange} />);
  open();
  expect(focused()).toBe("Sunday, January 31, 2027");
  press("PageDown");
  // February has no day 31.
  expect(focused()).toBe("Sunday, February 28, 2027");
  press("ArrowRight");
  expect(focused()).toBe("Monday, March 1, 2027");
  press("ArrowUp");
  press("Home");
  expect(focused()).toBe("Monday, February 22, 2027");
  fireEvent.click(document.activeElement ?? box);
  expect(onChange).toHaveBeenCalledExactlyOnceWith("2027-02-22");
});

it("keeps the time when the day changes, and can be left empty", () => {
  render(<DatePicker label="Day" time value="2027-01-31T16:05" onChange={onChange} />);
  open();
  fireEvent.click(screen.getByRole("button", { name: "Friday, January 1, 2027" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onChange).toHaveBeenLastCalledWith("2027-01-01T16:05");
  open();
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(onChange).toHaveBeenLastCalledWith("");
});

it("keeps selected minutes visible when the clock moves below the month", () => {
  render(<DatePicker label="Day" time value="2027-01-31T16:47" onChange={onChange} />);
  open();
  const selected = screen.getByRole("radio", { name: "47", checked: true });
  const scroll = vi.fn();
  selected.scrollIntoView = scroll;
  fireEvent(window, new Event("resize"));
  expect(scroll).toHaveBeenCalledOnce();
  expect(focused()).toBe("Sunday, January 31, 2027");
  toggle("closed");
  fireEvent(window, new Event("resize"));
  expect(scroll).toHaveBeenCalledOnce();
  expect(onChange).not.toHaveBeenCalled();
});

it("takes typed digits for the hour and forgets them with Esc", async () => {
  await initI18n("en", true);
  render(<TimePicker label="From" value={22 * 60} onChange={onChange} />);
  open();
  press("0");
  press("7");
  const [hours] = screen.getAllByRole<HTMLInputElement>("radio", { name: "07" });
  expect(hours?.checked).toBe(true);
  press("Escape");
  toggle("closed");
  expect(onChange).not.toHaveBeenCalled();
  open();
  press("9");
  press("Enter");
  expect(onChange).toHaveBeenCalledExactlyOnceWith(9 * 60);
});

it("keeps the half of the day in the 12-hour clock", () => {
  render(<TimePicker label="From" value={22 * 60 + 5} onChange={onChange} />);
  open();
  press("1");
  press("2");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  // Twelve in the afternoon is noon.
  expect(onChange).toHaveBeenLastCalledWith(12 * 60 + 5);
  open();
  fireEvent.click(screen.getByRole("radio", { name: "AM" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onChange).toHaveBeenLastCalledWith(10 * 60 + 5);
});
