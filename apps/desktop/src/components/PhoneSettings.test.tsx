import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { initI18n } from "../i18n";
import * as ipc from "../ipc";
import type { PhoneStatus } from "../ipc";
import { PhoneSettings } from "./PhoneSettings";

vi.mock("../ipc");

const OFF: PhoneStatus = { enabled: false, pending: null, connected: false, shareNames: false };
const READY: PhoneStatus = { enabled: true, pending: null, connected: false, shareNames: false };
const PENDING: PhoneStatus = {
  enabled: true,
  pending: "48291357",
  connected: false,
  shareNames: false,
};
const CONNECTED: PhoneStatus = {
  enabled: true,
  pending: null,
  connected: true,
  shareNames: false,
};
const CONNECTED_NAMES: PhoneStatus = { ...CONNECTED, shareNames: true };

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const control = () =>
  screen.getByRole<HTMLInputElement>("checkbox", { name: "Share with my phone" });
const namesControl = () =>
  screen.getByRole<HTMLInputElement>("checkbox", { name: "Share account and model names" });
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};
const expectAccessible = async (container: HTMLElement) => {
  const { violations } = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(violations).toEqual([]);
};

beforeEach(async () => {
  await initI18n("en");
  vi.mocked(ipc.phoneStatus).mockResolvedValue(OFF);
  vi.mocked(ipc.startPhone).mockResolvedValue(READY);
  vi.mocked(ipc.stopPhone).mockResolvedValue(OFF);
  vi.mocked(ipc.decidePhone).mockResolvedValue(CONNECTED);
  vi.mocked(ipc.unlinkPhone).mockResolvedValue(READY);
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("phone settings", () => {
  it("explains how to connect it and stays off until the user asks", async () => {
    const { container } = render(<PhoneSettings />);
    await waitFor(() => {
      expect(ipc.phoneStatus).toHaveBeenCalledOnce();
    });
    expect(control().checked).toBe(false);
    expect(ipc.startPhone).not.toHaveBeenCalled();
    expect(screen.getByText(/Install Tailscale on this PC and on the phone/)).toBeDefined();
    expect(screen.getByText(/sign in with the same account/)).toBeDefined();
    expect(screen.getByText("Turn on Share with my phone above.")).toBeDefined();
    expect(screen.queryByText(/tailscale serve/)).toBeNull();
    expect(screen.queryByText(/public certificates/)).toBeNull();
    expect(screen.getByText(/can only read your limits/)).toBeDefined();
    expect(screen.getByText(/hidden by default/)).toBeDefined();
    expect(screen.getByText(/may include email addresses/)).toBeDefined();
    expect(screen.getByText(/this PC is on/)).toBeDefined();
    expect(screen.getByText(/doesn't force a sync/)).toBeDefined();
    expect(screen.getByText(/24 hours/)).toBeDefined();
    expect(screen.getByText(/quit Argos/)).toBeDefined();
    expect(screen.getByText(/Turning it off closes the phone session/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull();
    expect(screen.queryByText(/QR/)).toBeNull();
    await expectAccessible(container);
  });

  it("starts only on a click and refreshes while it is on", async () => {
    vi.useFakeTimers();
    render(<PhoneSettings />);
    await settle();
    expect(ipc.phoneStatus).toHaveBeenCalledOnce();
    expect(control().checked).toBe(false);

    fireEvent.click(control());
    await settle();
    expect(ipc.startPhone).toHaveBeenCalledOnce();
    expect(control().checked).toBe(true);
    expect(screen.getByText("Waiting for the phone to ask to link.")).toBeDefined();
    expect(
      screen.getByText(/paste it into PowerShell, press Enter and leave the window open/),
    ).toBeDefined();
    expect(
      screen.getByText(/uncheck Funnel if the HTTPS consent page turns it on by default/),
    ).toBeDefined();
    expect(screen.getByText(/public certificates/)).toBeDefined();
    expect(screen.getByText(/Use a device name exclusive to Argos/)).toBeDefined();
    expect(screen.getByText(/this PC's and your network's name/)).toBeDefined();
    expect(
      screen.getByText(/If another website or Funnel uses that name, don't link the phone/),
    ).toBeDefined();
    expect(screen.getByText(/cookies are shared between ports/)).toBeDefined();
    expect(screen.getByText(/stop Serve before you leave/)).toBeDefined();
    expect(screen.getByText("tailscale serve --https=8444 http://127.0.0.1:47821")).toBeDefined();
    expect(screen.queryByText(/8443/)).toBeNull();
    expect(screen.getByText(/leave the window open/)).toBeDefined();
    expect(screen.getByText(/Ctrl\+C/)).toBeDefined();
    expect(screen.getByText(/Don't use Funnel/)).toBeDefined();
    expect(screen.getByText(/Copy the complete HTTPS URL/)).toBeDefined();
    expect(screen.getByText(/https:\/\/<device>\.<network>\.ts\.net:8444\//)).toBeDefined();
    expect(screen.getByText(/including :8444, or another service opens/)).toBeDefined();
    expect(screen.getByText(/Open that URL directly in Safari or Chrome/)).toBeDefined();
    expect(screen.getByText(/add it to the home screen/)).toBeDefined();
    expect(screen.getByText(/request access from its icon/)).toBeDefined();
    expect(screen.getByText(/same 8-digit code before approving/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull();

    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(ipc.phoneStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText("48291357")).toBeDefined();
    expect(screen.getByText("Does the phone show this 8-digit code?")).toBeDefined();
    expect(screen.getByText(/2 minutes/)).toBeDefined();
    expect(screen.getByText(/only one request/i)).toBeDefined();
    expect(namesControl().checked).toBe(false);
    expect(button("Approve")).toBeDefined();
    expect(button("Reject")).toBeDefined();
  });

  it("still reads the status after the double mount of StrictMode", async () => {
    render(
      <StrictMode>
        <PhoneSettings />
      </StrictMode>,
    );
    await waitFor(() => {
      expect(control().disabled).toBe(false);
    });
    expect(control().checked).toBe(false);
  });

  it("shows an unreadable status as unknown and lets the user try again", async () => {
    vi.mocked(ipc.phoneStatus).mockRejectedValueOnce("storage").mockResolvedValueOnce(OFF);
    render(<PhoneSettings />);
    await settle();
    expect(screen.getByText("The phone status is unknown.")).toBeDefined();
    expect(screen.queryByRole("checkbox", { name: "Share with my phone" })).toBeNull();
    expect(ipc.startPhone).not.toHaveBeenCalled();
    fireEvent.click(button("Try again"));
    await settle();
    expect(ipc.phoneStatus).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("The phone status is unknown.")).toBeNull();
    expect(control().checked).toBe(false);
    expect(control().disabled).toBe(false);
  });

  it("refreshes only once at a time while a read is in flight", async () => {
    vi.useFakeTimers();
    vi.mocked(ipc.phoneStatus)
      .mockResolvedValueOnce(OFF)
      .mockImplementationOnce(() => new Promise(() => undefined));
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(control());
    await settle();
    expect(control().checked).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(ipc.phoneStatus).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(ipc.phoneStatus).toHaveBeenCalledTimes(2);
  });

  it("approves only the pending code and rejects it when asked", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    const { unmount } = render(<PhoneSettings />);
    await settle();
    fireEvent.click(button("Approve"));
    await settle();
    expect(ipc.decidePhone).toHaveBeenLastCalledWith("48291357", true, false);
    expect(screen.getByText("The phone has permission to read your limits.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    unmount();

    vi.mocked(ipc.decidePhone).mockClear();
    vi.mocked(ipc.decidePhone).mockResolvedValue(READY);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(button("Reject"));
    await settle();
    expect(ipc.decidePhone).toHaveBeenCalledExactlyOnceWith("48291357", false, false);
    expect(screen.getByText("Waiting for the phone to ask to link.")).toBeDefined();
  });

  it("shares account and model names only when checked for an approval", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    vi.mocked(ipc.decidePhone).mockResolvedValue(CONNECTED_NAMES);
    const { unmount } = render(<PhoneSettings />);
    await settle();
    expect(namesControl().checked).toBe(false);
    fireEvent.click(namesControl());
    expect(namesControl().checked).toBe(true);
    fireEvent.click(button("Approve"));
    await settle();
    expect(ipc.decidePhone).toHaveBeenLastCalledWith("48291357", true, true);
    expect(screen.getByText(/Account and model names are shared\./)).toBeDefined();
    unmount();

    vi.mocked(ipc.decidePhone).mockClear();
    vi.mocked(ipc.decidePhone).mockResolvedValue(READY);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(namesControl());
    fireEvent.click(button("Reject"));
    await settle();
    expect(ipc.decidePhone).toHaveBeenCalledExactlyOnceWith("48291357", false, false);
  });

  it("resets name sharing when the pending code changes", async () => {
    vi.useFakeTimers();
    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(namesControl());
    expect(namesControl().checked).toBe(true);
    vi.mocked(ipc.phoneStatus).mockResolvedValue({ ...PENDING, pending: "84736251" });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(screen.getByText("84736251")).toBeDefined();
    expect(namesControl().checked).toBe(false);
  });

  it("resets name sharing after unlinking", async () => {
    vi.useFakeTimers();
    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    vi.mocked(ipc.decidePhone).mockResolvedValue(CONNECTED_NAMES);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(namesControl());
    fireEvent.click(button("Approve"));
    await settle();
    expect(screen.getByText(/Account and model names are shared\./)).toBeDefined();
    vi.mocked(ipc.unlinkPhone).mockResolvedValue(READY);
    fireEvent.click(button("Unlink"));
    await settle();
    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(screen.getByText("48291357")).toBeDefined();
    expect(namesControl().checked).toBe(false);
  });

  it("shows whether account and model names are shared when authorized", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue(CONNECTED);
    const { unmount } = render(<PhoneSettings />);
    await settle();
    expect(screen.getByText("The phone has permission to read your limits.")).toBeDefined();
    expect(screen.getByText(/Account and model names aren't shared\./)).toBeDefined();
    expect(screen.getByText(/To change this, unlink the phone and link it again\./)).toBeDefined();
    unmount();

    vi.mocked(ipc.phoneStatus).mockResolvedValue(CONNECTED_NAMES);
    render(<PhoneSettings />);
    await settle();
    expect(screen.getByText("The phone has permission to read your limits.")).toBeDefined();
    expect(screen.getByText(/Account and model names are shared\./)).toBeDefined();
    expect(screen.getByText(/To change this, unlink the phone and link it again\./)).toBeDefined();
  });

  it("unlinks the phone while sharing stays on", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue(CONNECTED);
    vi.mocked(ipc.unlinkPhone).mockResolvedValue(READY);
    render(<PhoneSettings />);
    await settle();
    expect(screen.getByText("The phone has permission to read your limits.")).toBeDefined();
    expect(screen.getByText(/Account and model names aren't shared\./)).toBeDefined();
    fireEvent.click(button("Unlink"));
    await settle();
    expect(ipc.unlinkPhone).toHaveBeenCalledOnce();
    expect(control().checked).toBe(true);
    expect(screen.getByText("Waiting for the phone to ask to link.")).toBeDefined();
    expect(screen.queryByText(/has permission to read/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull();
    expect(screen.getByText("tailscale serve --https=8444 http://127.0.0.1:47821")).toBeDefined();
  });

  it("keeps an action failure until another attempt even after a refresh", async () => {
    vi.useFakeTimers();
    vi.mocked(ipc.phoneStatus).mockResolvedValue(CONNECTED);
    vi.mocked(ipc.unlinkPhone).mockRejectedValueOnce("phone_failed").mockResolvedValueOnce(READY);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(button("Unlink"));
    await settle();
    expect(screen.getByText("Couldn't change the phone connection.")).toBeDefined();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(ipc.phoneStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Couldn't change the phone connection.")).toBeDefined();
    fireEvent.click(button("Unlink"));
    await settle();
    expect(ipc.unlinkPhone).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Couldn't change the phone connection.")).toBeNull();
    expect(screen.getByText("Waiting for the phone to ask to link.")).toBeDefined();
  });

  it("warns in Spanish to uncheck Funnel on the HTTPS consent page", async () => {
    await initI18n("es");
    vi.mocked(ipc.phoneStatus).mockResolvedValue(CONNECTED);
    render(<PhoneSettings />);
    await settle();
    expect(
      screen.getByText(
        /desmarca Funnel si la página de consentimiento de HTTPS lo activa por defecto/,
      ),
    ).toBeDefined();
    expect(screen.getByText(/Usa un nombre de equipo exclusivo para Argos/)).toBeDefined();
    expect(screen.getByText(/este PC y el de tu red/)).toBeDefined();
    expect(screen.getByText(/https:\/\/<equipo>\.<red>\.ts\.net:8444\//)).toBeDefined();
    expect(screen.getByText(/incluido :8444, o se abre otro servicio/)).toBeDefined();
    expect(screen.getByRole("button", { name: "Desvincular" })).toBeDefined();
  });

  it("does not approve a pending value that is not eight digits, but still rejects it", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue({ ...PENDING, pending: "1234" });
    vi.mocked(ipc.decidePhone).mockResolvedValue(READY);
    render(<PhoneSettings />);
    await settle();
    expect(button("Approve").disabled).toBe(true);
    fireEvent.click(button("Reject"));
    await settle();
    expect(ipc.decidePhone).toHaveBeenCalledExactlyOnceWith("1234", false, false);
  });

  it("turns off to revoke the phone and stops refreshing", async () => {
    vi.useFakeTimers();
    vi.mocked(ipc.phoneStatus).mockResolvedValue(CONNECTED);
    render(<PhoneSettings />);
    await settle();
    expect(control().checked).toBe(true);
    expect(screen.getByText("The phone has permission to read your limits.")).toBeDefined();

    fireEvent.click(control());
    await settle();
    expect(ipc.stopPhone).toHaveBeenCalledOnce();
    expect(control().checked).toBe(false);
    expect(screen.queryByText(/has permission to read/)).toBeNull();
    expect(screen.queryByText(/tailscale serve/)).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_500);
    });
    expect(ipc.phoneStatus).toHaveBeenCalledOnce();
  });

  it("does not let a late refresh turn the phone back on after stopping", async () => {
    vi.useFakeTimers();
    let late: (value: PhoneStatus) => void = () => undefined;
    vi.mocked(ipc.phoneStatus)
      .mockResolvedValueOnce(OFF)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            late = resolve;
          }),
      );
    vi.mocked(ipc.stopPhone).mockResolvedValue(OFF);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(control());
    await settle();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    fireEvent.click(control());
    await settle();
    expect(ipc.stopPhone).toHaveBeenCalledOnce();
    expect(control().checked).toBe(false);
    late(PENDING);
    await settle();
    expect(screen.queryByText("48291357")).toBeNull();
    expect(control().checked).toBe(false);
  });

  it("sends one action at a time", async () => {
    let finish: (value: PhoneStatus) => void = () => undefined;
    vi.mocked(ipc.startPhone).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<PhoneSettings />);
    await settle();
    const toggle = control();
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(ipc.startPhone).toHaveBeenCalledOnce();
    finish(READY);
    await settle();
    expect(control().checked).toBe(true);
  });

  it("shows a generic message when a change fails and can try again", async () => {
    vi.mocked(ipc.startPhone).mockRejectedValueOnce("phone_failed").mockResolvedValueOnce(READY);
    render(<PhoneSettings />);
    await settle();
    fireEvent.click(control());
    await settle();
    expect(screen.getByText("Couldn't change the phone connection.")).toBeDefined();
    expect(control().checked).toBe(false);
    fireEvent.click(control());
    await settle();
    expect(ipc.startPhone).toHaveBeenCalledTimes(2);
    expect(control().checked).toBe(true);
    expect(screen.queryByText("Couldn't change the phone connection.")).toBeNull();
  });

  it("stays off when a mock or unexpected answer has no status", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue(undefined as unknown as PhoneStatus);
    render(<PhoneSettings />);
    await settle();
    expect(control().disabled).toBe(false);
    expect(control().checked).toBe(false);
  });

  it("has no detectable accessibility problems with a pending request", async () => {
    vi.mocked(ipc.phoneStatus).mockResolvedValue(PENDING);
    const { container } = render(<PhoneSettings />);
    await settle();
    await expectAccessible(container);
  });
});
