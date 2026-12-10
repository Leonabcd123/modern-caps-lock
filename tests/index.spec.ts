// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/platform-detection.js", () => ({
  getPlatformInfo: vi.fn(),
}));

import { getPlatformInfo } from "../src/platform-detection.js";

type Os = "Windows" | "Mac" | "Linux" | "Unknown";

type NavOpts = {
  mobile?: boolean;
};

async function loadModule(
  os: Os,
  navOpts: NavOpts = {},
): Promise<typeof import("../src/index.js")> {
  vi.resetModules();
  vi.mocked(getPlatformInfo).mockReturnValue({
    os,
    isMobile: navOpts.mobile ?? false,
  });
  return import("../src/index.js");
}

type ModuleExports = Awaited<ReturnType<typeof loadModule>>;

function keyEvent(
  type: "keydown" | "keyup",
  { key, capsLock = false }: { key: string; capsLock?: boolean },
): KeyboardEvent {
  const event = new KeyboardEvent(type, { key, bubbles: true });
  event.getModifierState = vi.fn((mod) =>
    mod === "CapsLock" ? capsLock : false,
  );
  return event;
}

function mouseEvent(
  type: "mousedown" | "mousemove" | "wheel",
  capsLock: boolean,
): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true });
  event.getModifierState = vi.fn((mod) =>
    mod === "CapsLock" ? capsLock : false,
  );
  return event;
}

function setEventTimestamp(event: Event, timestamp: number): Event {
  Object.defineProperty(event, "timeStamp", {
    value: timestamp,
  });
  return event;
}

function dispatch(event: Event): void {
  document.dispatchEvent(event);
}

function expectMouseEventsToUpdateState(isCapsLockOn: () => boolean): void {
  dispatch(mouseEvent("mousedown", true));
  expect(isCapsLockOn()).toBe(true);

  dispatch(mouseEvent("mousemove", false));
  expect(isCapsLockOn()).toBe(false);

  dispatch(mouseEvent("wheel", true));
  expect(isCapsLockOn()).toBe(true);
}

function expectMouseEventsToNotUpdateState(isCapsLockOn: () => boolean): void {
  dispatch(mouseEvent("mousedown", true));
  expect(isCapsLockOn()).toBe(false);

  dispatch(mouseEvent("mousemove", true));
  expect(isCapsLockOn()).toBe(false);

  dispatch(mouseEvent("wheel", true));
  expect(isCapsLockOn()).toBe(false);
}

describe("caps-lock-state", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("initial state", () => {
    it("defaults to caps lock off before any events fire", async () => {
      const { isCapsLockOn } = await loadModule("Windows");
      expect(isCapsLockOn()).toBe(false);
    });
  });

  describe("onCapsLockChange", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];
    let onCapsLockChange: ModuleExports["onCapsLockChange"];

    beforeEach(async () => {
      ({ isCapsLockOn, onCapsLockChange } = await loadModule("Windows"));
    });

    it("invokes the callback with the new state when caps lock toggles", () => {
      const cb = vi.fn();
      onCapsLockChange(cb);

      dispatch(keyEvent("keydown", { key: "a", capsLock: true }));

      expect(isCapsLockOn()).toBe(true);
      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenCalledWith(true);
    });

    it("does not invoke the callback when the state doesn't change", () => {
      const cb = vi.fn();
      onCapsLockChange(cb);

      dispatch(keyEvent("keydown", { key: "a", capsLock: false }));

      expect(cb).not.toHaveBeenCalled();
    });

    it("supports multiple registered callbacks", () => {
      const cb1 = vi.fn();
      const cb2 = vi.fn();
      onCapsLockChange(cb1);
      onCapsLockChange(cb2);

      dispatch(keyEvent("keydown", { key: "a", capsLock: true }));

      expect(cb1).toHaveBeenCalledWith(true);
      expect(cb2).toHaveBeenCalledWith(true);
    });
  });

  describe("event ordering", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];
    let onCapsLockChange: ModuleExports["onCapsLockChange"];

    beforeEach(async () => {
      ({ isCapsLockOn, onCapsLockChange } = await loadModule("Windows"));
    });

    it("ignores an older mouse event arriving after a newer keyboard event", () => {
      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "a", capsLock: true }),
          200,
        ),
      );
      expect(isCapsLockOn()).toBe(true);

      dispatch(setEventTimestamp(mouseEvent("mousedown", false), 100));

      expect(isCapsLockOn()).toBe(true);
    });

    it("ignores an older keyboard event arriving after a newer mouse event", () => {
      dispatch(setEventTimestamp(mouseEvent("mousedown", true), 200));
      expect(isCapsLockOn()).toBe(true);

      dispatch(
        setEventTimestamp(
          keyEvent("keyup", { key: "a", capsLock: false }),
          100,
        ),
      );

      expect(isCapsLockOn()).toBe(true);
    });

    it("processes events with identical timestamps", () => {
      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "a", capsLock: true }),
          100,
        ),
      );
      expect(isCapsLockOn()).toBe(true);

      dispatch(setEventTimestamp(mouseEvent("mousedown", false), 100));

      expect(isCapsLockOn()).toBe(false);
    });

    it("does not invoke callbacks when an older event is ignored", () => {
      const cb = vi.fn();
      onCapsLockChange(cb);

      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "a", capsLock: true }),
          200,
        ),
      );

      expect(cb).toHaveBeenCalledTimes(1);
      expect(cb).toHaveBeenLastCalledWith(true);

      dispatch(setEventTimestamp(mouseEvent("mousedown", false), 100));

      expect(isCapsLockOn()).toBe(true);
      expect(cb).toHaveBeenCalledTimes(1);
    });

    it("advances the timestamp even when an event doesn't change the state", () => {
      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "a", capsLock: true }),
          100,
        ),
      );
      expect(isCapsLockOn()).toBe(true);

      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "a", capsLock: true }),
          200,
        ),
      );

      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "a", capsLock: false }),
          150,
        ),
      );

      expect(isCapsLockOn()).toBe(true);
    });
  });

  describe("listeners are not blocked by stopPropagation", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];
    let blocker: (event: Event) => void;
    const blockedTypes = ["keydown", "keyup", "mousedown"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Windows"));
      blocker = (event) => event.stopPropagation();
      blockedTypes.forEach((type) =>
        document.body.addEventListener(type, blocker),
      );
    });

    afterEach(() => {
      blockedTypes.forEach((type) =>
        document.body.removeEventListener(type, blocker),
      );
    });

    it("still updates state from a keydown whose propagation is stopped on the way up", () => {
      document.body.dispatchEvent(
        keyEvent("keydown", { key: "a", capsLock: true }),
      );
      expect(isCapsLockOn()).toBe(true);
    });

    it("still updates state from a keyup whose propagation is stopped on the way up", () => {
      document.body.dispatchEvent(
        keyEvent("keyup", { key: "a", capsLock: true }),
      );
      expect(isCapsLockOn()).toBe(true);
    });

    it("still updates state from a mouse event whose propagation is stopped on the way up", () => {
      document.body.dispatchEvent(mouseEvent("mousedown", true));
      expect(isCapsLockOn()).toBe(true);
    });
  });

  describe("Windows", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Windows"));
    });

    it("sets state from getModifierState on keydown", () => {
      dispatch(keyEvent("keydown", { key: "a", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keydown", { key: "a", capsLock: false }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("updates state from getModifierState on keyup", () => {
      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "b", capsLock: false }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("trusts keydown on the CapsLock key itself", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("trusts keyup on the CapsLock key itself", () => {
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("updates state from mouse events on desktop", () => {
      expectMouseEventsToUpdateState(isCapsLockOn);
    });

    it("ignores an autofill-sent plain Event on keydown rather than throwing or altering state", () => {
      dispatch(keyEvent("keydown", { key: "a", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      expect(() => {
        dispatch(new Event("keydown", { bubbles: true }));
      }).not.toThrow();
      expect(isCapsLockOn()).toBe(true);
    });

    it("ignores an autofill-sent plain Event on keyup rather than throwing or altering state", () => {
      dispatch(keyEvent("keydown", { key: "a", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      expect(() => {
        dispatch(new Event("keyup", { bubbles: true }));
      }).not.toThrow();
      expect(isCapsLockOn()).toBe(true);
    });
  });

  describe("Mac (desktop)", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Mac", { mobile: false }));
    });

    it("turns on when CapsLock is pressed (keydown)", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("trusts modifier state on CapsLock keydown rather than assuming it always means enabling (Firefox sends keydown for disabling too)", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      // Chromium only ever fires keydown to enable Caps Lock, relying on keyup
      // to disable it. Firefox fires keydown for both, so a keydown reporting
      // the modifier as off must actually turn state off, not be ignored.
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: false }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("does not update state on keydown for a non-CapsLock key", () => {
      dispatch(keyEvent("keydown", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("turns off when CapsLock is released (keyup)", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: false }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("updates state from a regular key's keyup", () => {
      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("updates state from mouse events on desktop", () => {
      expectMouseEventsToUpdateState(isCapsLockOn);
    });
  });

  describe("Mac (iPad, virtual keyboard)", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Mac", { mobile: true }));
    });

    it("ignores regular-key keyups until modifier state has ever been observed as true on keyup", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "b", capsLock: false }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "b", capsLock: false }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("toggles directly via the CapsLock key itself", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: false }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("ignores mouse events entirely on iPad", () => {
      expectMouseEventsToNotUpdateState(isCapsLockOn);
    });
  });

  describe("Mobile, non-iPad (e.g. Android)", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Linux", { mobile: true }));
    });

    it("updates state on keyup", () => {
      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("ignores unidentified keypresses on keyup", () => {
      dispatch(keyEvent("keyup", { key: "Unidentified", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);

      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "Unidentified", capsLock: false }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("does not trust a mouse event reporting caps lock ON", () => {
      dispatch(mouseEvent("mousedown", true));
      expect(isCapsLockOn()).toBe(false);
    });

    it("does trust a mouse event reporting caps lock OFF", () => {
      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(mouseEvent("mousedown", false));
      expect(isCapsLockOn()).toBe(false);
    });
  });

  describe("Unknown", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Unknown"));
    });

    it("does not update state on keydown for any key", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);

      dispatch(keyEvent("keydown", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("does not update state on keyup for any key", () => {
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);

      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("ignores mouse events", () => {
      expectMouseEventsToNotUpdateState(isCapsLockOn);
    });
  });

  describe("Linux", () => {
    let isCapsLockOn: ModuleExports["isCapsLockOn"];

    beforeEach(async () => {
      ({ isCapsLockOn } = await loadModule("Linux", { mobile: false }));
    });

    it("turns on immediately on CapsLock keydown when modifier state currently reads false", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: false }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("does not update state on keydown for a non-CapsLock key", () => {
      dispatch(keyEvent("keydown", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("defers turning off until caps lock keyup when modifier state currently reads true on keydown", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: false }));
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("does not let an interleaved keypress on a different key clear the deferred CapsLock toggle", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: false }));
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keydown", { key: "x", capsLock: true }));
      dispatch(keyEvent("keyup", { key: "x", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("updates state from a regular key's keyup", () => {
      dispatch(keyEvent("keyup", { key: "b", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("ignores a stray CapsLock keyup that wasn't deferred", () => {
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);
    });

    it("ignores a stray CapsLock keyup after a deferred disable has already been consumed", () => {
      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: false }));
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keydown", { key: "CapsLock", capsLock: true }));
      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(false);

      dispatch(mouseEvent("mousedown", true));
      expect(isCapsLockOn()).toBe(true);

      dispatch(keyEvent("keyup", { key: "CapsLock", capsLock: true }));
      expect(isCapsLockOn()).toBe(true);
    });

    it("does not run Linux handler side effects for a stale CapsLock keydown", () => {
      dispatch(setEventTimestamp(mouseEvent("mousedown", true), 200));
      expect(isCapsLockOn()).toBe(true);

      // Stale keydown that would arm the deferred-disable flag (modifier reads true)
      dispatch(
        setEventTimestamp(
          keyEvent("keydown", { key: "CapsLock", capsLock: true }),
          100,
        ),
      );

      // Fresh keyup should NOT disable, since the stale keydown must have been ignored
      dispatch(
        setEventTimestamp(
          keyEvent("keyup", { key: "CapsLock", capsLock: true }),
          300,
        ),
      );
      expect(isCapsLockOn()).toBe(true);
    });

    it("updates state from mouse events", () => {
      expectMouseEventsToUpdateState(isCapsLockOn);
    });
  });
});
